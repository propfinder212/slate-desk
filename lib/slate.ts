import {
  injuriesForTeam,
  loadDefense,
  loadInjuries,
  loadRosters,
  loadScoreboard,
} from "./espn";
import { matchPlayerId, normName, seasonEndYear, seasonLabel } from "./names";
import { oddsConfigured, type RawOffer } from "./odds";
import type { BookOffer, InjuryItem, MarketKey, OddsMeta, SlatePlayer, SlateResponse } from "./types";
import { MARKET_KEYS } from "./types";

const DEFENSE_NOTE_FALLBACK =
  "Opponent defensive ranks are unavailable because the team-statistics feed did not return.";

export async function buildSlate(date: string, allowOdds: boolean): Promise<SlateResponse> {
  const endYear = seasonEndYear(date);
  const scoreboard = await loadScoreboard(date);
  const games = scoreboard.value.games;
  const seasonYear = scoreboard.value.seasonEndYear || endYear;
  const [injuries, defense] = await Promise.all([
    loadInjuries().catch(() => null),
    loadDefense(seasonYear).catch(() => null),
  ]);
  const abbrs = games.flatMap((game) => [game.home.abbr, game.away.abbr]);
  const rosters = await loadRosters(abbrs);
  const rosterByAbbr = new Map(rosters.map((roster) => [roster.abbr.toUpperCase(), roster.players]));
  const missingRosters = rosters.filter((roster) => roster.players.length === 0 && roster.updatedAt == null).map((roster) => roster.abbr);
  const injuryMap = injuries?.value ?? {};
  const odds = blankOdds(allowOdds && oddsConfigured());

  const players: SlatePlayer[] = [];
  const unmatched: OddsMeta["unmatched"] = [];
  const seenUnmatched = new Set<string>();

  for (const game of games) {
    const homeRoster = rosterByAbbr.get(game.home.abbr.toUpperCase()) ?? [];
    const awayRoster = rosterByAbbr.get(game.away.abbr.toUpperCase()) ?? [];
    const offers = indexOffers(
      [],
      [...homeRoster, ...awayRoster],
      unmatched,
      seenUnmatched,
      gameLabel(game),
    );
    pushTeam(players, homeRoster, game, true, injuryMap, offers);
    pushTeam(players, awayRoster, game, false, injuryMap, offers);
  }

  odds.unmatched = unmatched.slice(0, 12);
  return {
    date,
    season: seasonLabel(seasonYear),
    seasonEndYear: seasonYear,
    games: games.map((game) => ({
      id: game.id,
      tip: game.tip,
      status: game.status,
      home: game.home,
      away: game.away,
    })),
    players,
    missingRosters,
    injuries: injuryMap,
    defense: defense?.value.byAbbr ?? {},
    defenseNote: defense?.value.note ?? DEFENSE_NOTE_FALLBACK,
    odds,
    sources: {
      scoreboard: { label: "ESPN scoreboard", updatedAt: scoreboard.updatedAt },
      injuries: {
        label: "ESPN injury report",
        updatedAt: injuries?.updatedAt ?? null,
      },
      defense: {
        label: "ESPN team statistics, opponent splits",
        updatedAt: defense?.updatedAt ?? null,
      },
      odds: {
        label: odds.configured ? "The Odds API, one US market for the open game" : "The Odds API not configured",
        updatedAt: odds.updatedAt,
      },
    },
  };
}

function gameLabel(game: { away: { abbr: string }; home: { abbr: string } }): string {
  return `${game.away.abbr} @ ${game.home.abbr}`;
}

function pushTeam(
  players: SlatePlayer[],
  roster: { id: string; name: string; pos: string | null; jersey: string | null }[],
  game: { id: string; tip: string; home: { abbr: string; name: string }; away: { abbr: string; name: string } },
  home: boolean,
  injuries: Record<string, InjuryItem[]>,
  offersById: Map<string, Partial<Record<MarketKey, BookOffer[]>>>,
) {
  const team = home ? game.home : game.away;
  const opponent = home ? game.away : game.home;
  const teamInjuries = injuriesForTeam(injuries, team.name);
  for (const player of roster) {
    const injury = findInjury(teamInjuries, player.id, player.name);
    players.push({
      id: player.id,
      name: player.name,
      pos: player.pos,
      jersey: player.jersey,
      teamAbbr: team.abbr,
      teamName: team.name,
      opponentAbbr: opponent.abbr,
      opponentName: opponent.name,
      home,
      gameId: game.id,
      tip: game.tip,
      injury: injury ? { status: injury.status, detail: injury.detail } : null,
      offers: offersById.get(player.id) ?? {},
    });
  }
}

function findInjury(items: InjuryItem[], id: string, name: string): InjuryItem | null {
  const byId = items.find((item) => item.playerId === id);
  if (byId) return byId;
  const target = normName(name);
  return items.find((item) => normName(item.name) === target) ?? null;
}

function indexOffers(
  offers: RawOffer[],
  roster: { id: string; name: string }[],
  unmatched: OddsMeta["unmatched"],
  seen: Set<string>,
  game: string,
): Map<string, Partial<Record<MarketKey, BookOffer[]>>> {
  const byPlayer = new Map<string, Partial<Record<MarketKey, BookOffer[]>>>();
  for (const offer of offers) {
    const id = matchPlayerId(offer.playerName, roster);
    if (!id) {
      const key = `${game}|${offer.market}|${normName(offer.playerName)}|${offer.book}`;
      if (!seen.has(key) && unmatched.length < 40) {
        seen.add(key);
        unmatched.push({
          playerName: offer.playerName,
          market: offer.market,
          bookTitle: offer.title,
          game,
        });
      }
      continue;
    }
    const bucket = byPlayer.get(id) ?? {};
    const list = bucket[offer.market] ?? [];
    list.push({
      book: offer.book,
      title: offer.title,
      line: offer.line,
      overPrice: offer.overPrice,
      underPrice: offer.underPrice,
      updatedAt: offer.updatedAt,
    });
    bucket[offer.market] = list;
    byPlayer.set(id, bucket);
  }
  return byPlayer;
}

function blankOdds(configured: boolean): OddsMeta {
  return {
    configured,
    error: null,
    updatedAt: null,
    requestsRemaining: null,
    fanaticsSeen: false,
    books: [],
    coverage: Object.fromEntries(MARKET_KEYS.map((market) => [market, { fanatics: 0, anyBook: 0 }])) as OddsMeta["coverage"],
    unmatched: [],
  };
}

export async function buildLogs(
  ids: string[],
  opponents: string[],
  seasonEndYear: number,
  includeLast: boolean,
) {
  const { loadPlayerGames } = await import("./espn");
  const { playoffNote } = await import("./espn");
  const { mapPool } = await import("./cache");
  const rows = await mapPool(ids, 4, async (id, index) => {
      try {
        const current = await loadPlayerGames(id, seasonEndYear);
        const opponent = opponents[index] && opponents[index] !== "-" ? opponents[index] : null;
        let games = current.games;
        let playoffH2HNote: string | null = null;
        if (includeLast) {
          const last = await loadPlayerGames(id, seasonEndYear - 1);
          games = [...current.games, ...last.games];
          playoffH2HNote = playoffNote(last.games, opponent, seasonLabel(seasonEndYear - 1));
        }
        return { id, games, error: null, updatedAt: current.updatedAt, playoffH2HNote };
      } catch {
        return {
          id,
          games: [],
          error: "Game log unavailable",
          updatedAt: null,
          playoffH2HNote: null,
        };
      }
    });
  return rows;
}
