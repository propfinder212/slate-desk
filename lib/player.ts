import { averageOf } from "./hitrates";
import { normName, sameTeam, seasonEndYear, seasonLabel } from "./names";
import { oddsConfigured } from "./odds";
import { defenseForMarket } from "./parse";
import type { ClientGame, PlayerResponse, TeammateSplit } from "./types";
import {
  loadAthlete,
  loadDefense,
  loadInjuries,
  loadMissedGames,
  loadPlayerGames,
  loadScoreboard,
  playoffNote,
} from "./espn";

export async function buildPlayer(id: string, date: string, allowOdds: boolean): Promise<PlayerResponse | null> {
  const endYear = seasonEndYear(date);
  const athlete = await loadAthlete(id);
  const profile = athlete.value;
  if (!profile) return null;
  const scoreboard = await loadScoreboard(date);
  const seasonYear = scoreboard.value.seasonEndYear || endYear;
  const game = profile.teamName
    ? scoreboard.value.games.find(
        (row) => row.home.name === profile.teamName || row.away.name === profile.teamName,
      ) ?? null
    : null;
  const home = game && profile.teamName === game.home.name;
  const opponent = game ? (home ? game.away : game.home) : null;
  const [current, last, injuries, defense] = await Promise.all([
    loadPlayerGames(id, seasonYear),
    loadPlayerGames(id, seasonYear - 1).catch(() => ({ games: [] as ClientGame[], updatedAt: null })),
    loadInjuries().catch(() => null),
    loadDefense(seasonYear).catch(() => null),
  ]);
  const games = [...current.games, ...last.games];
  let missed = null;
  let missedNote =
    "Did-not-play dates are unavailable. Hit rates already exclude any game that is not a played line in the ESPN game log.";
  if (profile.teamAbbr) {
    try {
      missed = await loadMissedGames(profile.teamAbbr, seasonYear, current.games);
      missedNote =
        missed.length === 0
          ? `No completed ${seasonLabel(seasonYear)} regular-season games for ${profile.teamAbbr} are missing from this player's ESPN log. Preseason is excluded from hit rates.`
          : `${missed.length} completed ${seasonLabel(seasonYear)} regular-season ${profile.teamAbbr} game${missed.length === 1 ? "" : "s"} ${missed.length === 1 ? "is" : "are"} not in this player's ESPN log (did not play, inactive, or not yet on the roster). Those games are excluded from hit rates. Preseason is excluded too.`;
    } catch {
      missed = null;
    }
  }

  const teamInjuries = profile.teamName ? injuries?.value[profile.teamName] ?? [] : [];
  const opponentInjuries = opponent ? injuries?.value[opponent.name] ?? [] : [];
  const defenseTeam = opponent
    ? defense?.value.byAbbr[opponent.abbr] ?? findDefense(defense?.value.byAbbr ?? {}, opponent.abbr)
    : null;

  const offers: PlayerResponse["offers"] = {};
  const odds: PlayerResponse["odds"] = {
    configured: allowOdds && oddsConfigured(),
    error: null,
    updatedAt: null,
    fanaticsSeen: false,
    books: [],
    requestsRemaining: null,
  };

  const splits = await teammateSplits(id, profile.teamAbbr, teamInjuries, games, seasonLabel(seasonYear));

  return {
    id,
    name: profile.name,
    season: seasonLabel(seasonYear),
    pos: profile.pos,
    jersey: profile.jersey,
    teamAbbr: profile.teamAbbr,
    teamName: profile.teamName,
    opponentAbbr: opponent?.abbr ?? null,
    opponentName: opponent?.name ?? null,
    home: game ? Boolean(home) : null,
    gameId: game?.id ?? null,
    tip: game?.tip ?? null,
    gameStatus: game?.status ?? null,
    games,
    missed,
    missedNote,
    playoffH2HNote: playoffNote(last.games, opponent?.abbr ?? null, seasonLabel(seasonYear - 1)),
    injuries: { team: teamInjuries, opponent: opponentInjuries },
    defense: defenseTeam,
    defenseNote: defense?.value.note ?? "Opponent team totals are unavailable.",
    splits,
    splitNote:
      "Absence context uses teammates listed Out. A game counts as without that teammate only after their first played game this season, on the same team, when their ESPN log has no played line that night. It is not a projected usage boost.",
    offers,
    odds,
    sources: {
      logs: { label: "ESPN player game logs", updatedAt: current.updatedAt },
      injuries: { label: "ESPN injury report", updatedAt: injuries?.updatedAt ?? null },
      defense: { label: "ESPN team statistics, opponent splits", updatedAt: defense?.updatedAt ?? null },
      odds: {
        label: odds.configured ? "The Odds API, one US market for this game" : "The Odds API not configured",
        updatedAt: odds.updatedAt,
      },
    },
  };
}

function findDefense(map: Record<string, PlayerResponse["defense"]>, abbr: string) {
  return Object.values(map).find((team) => team && sameTeam(team.abbr, abbr)) ?? null;
}

async function teammateSplits(
  playerId: string,
  teamAbbr: string | null,
  injuries: { playerId: string | null; name: string; status: string }[],
  playerGames: ClientGame[],
  season: string,
): Promise<TeammateSplit[]> {
  if (!teamAbbr) return [];
  const outs = injuries.filter(
    (item) => item.playerId && item.playerId !== playerId && item.status.toLowerCase() === "out",
  );
  const capped = outs.slice(0, 5);
  const { mapPool } = await import("./cache");
  const rows = await mapPool(capped, 3, async (teammate) => {
    try {
      const log = await loadPlayerGames(teammate.playerId!, seasonEndFromLabel(season));
      return splitFor(teammate, log.games, playerGames, teamAbbr, season);
    } catch {
      return {
        id: teammate.playerId!,
        name: teammate.name,
        status: teammate.status,
        minutesPerGame: null,
        gamesPlayed: 0,
        flagged: false,
        withGameIds: [],
        withoutGameIds: [],
        note: `Game log for ${teammate.name} is unavailable, so the with/without split is not shown.`,
      } satisfies TeammateSplit;
    }
  });
  if (outs.length > capped.length) {
    rows.push({
      id: "more",
      name: `${outs.length - capped.length} more teammates listed Out`,
      status: "Out",
      minutesPerGame: null,
      gamesPlayed: 0,
      flagged: false,
      withGameIds: [],
      withoutGameIds: [],
      note: "Splits are limited to five Out teammates so the injury feed is not requested unbounded.",
    });
  }
  return rows;
}

function seasonEndFromLabel(season: string): number {
  const match = season.match(/^(\d{4})-/);
  return match ? Number(match[1]) + 1 : new Date().getUTCFullYear();
}

function splitFor(
  teammate: { playerId: string | null; name: string; status: string },
  teammateGames: ClientGame[],
  playerGames: ClientGame[],
  teamAbbr: string,
  season: string,
): TeammateSplit {
  const theirs = teammateGames.filter(
    (game) => game.played && game.seasonType === "regular" && game.season === season && sameTeam(game.teamAbbr, teamAbbr),
  );
  const minutes = averageOf(theirs.map((game) => game.min));
  const flagged = (minutes ?? 0) >= 24;
  if (theirs.length === 0) {
    return {
      id: teammate.playerId ?? teammate.name,
      name: teammate.name,
      status: teammate.status,
      minutesPerGame: minutes,
      gamesPlayed: 0,
      flagged: false,
      withGameIds: [],
      withoutGameIds: [],
      note: `${teammate.name} is ${teammate.status}, and has no played ${season} regular-season game with ${teamAbbr} in the ESPN log. The split is unavailable.`,
    };
  }
  const first = theirs.map((game) => game.etDate).sort()[0];
  const theirsIds = new Set(theirs.map((game) => game.id));
  const relevant = playerGames.filter(
    (game) =>
      game.played &&
      game.seasonType === "regular" &&
      game.season === season &&
      sameTeam(game.teamAbbr, teamAbbr) &&
      game.etDate >= first,
  );
  const withGameIds = relevant.filter((game) => theirsIds.has(game.id)).map((game) => game.id);
  const withoutGameIds = relevant.filter((game) => !theirsIds.has(game.id)).map((game) => game.id);
  const mpgText = minutes == null ? "minutes unavailable" : `${minutes.toFixed(1)} minutes per game`;
  return {
    id: teammate.playerId ?? teammate.name,
    name: teammate.name,
    status: teammate.status,
    minutesPerGame: minutes,
    gamesPlayed: theirs.length,
    flagged,
    withGameIds,
    withoutGameIds,
    note: flagged
      ? `${teammate.name} is Out and averages ${mpgText} this season. In ${withGameIds.length} overlapping games together, compare with ${withoutGameIds.length} games after ${teammate.name}'s first appearance where they have no played line. Small samples stay small.`
      : `${teammate.name} is Out (${mpgText}). The absence flag is reserved for Out teammates at 24 or more minutes per game. Sample: ${withGameIds.length} with, ${withoutGameIds.length} without.`,
  };
}

export function marketDefense(market: string) {
  return defenseForMarket(market);
}
