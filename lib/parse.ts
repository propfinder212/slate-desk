import { canonAbbr, seasonLabel, toEtDate } from "./names";
import type { ClientGame, InjuryItem, MissedGame, SeasonType, TeamDefense, DefenseStatKey } from "./types";

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

export function parseCount(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const value = raw.trim();
  if (value === "" || value === "--" || value.toLowerCase() === "dnp" || value.toLowerCase() === "did not play") {
    return null;
  }
  if (value.includes("-") && !value.startsWith("-")) {
    const made = Number(value.split("-")[0]);
    return Number.isFinite(made) ? made : null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseMinutes(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const value = raw.trim();
  if (value === "" || value === "--" || value.toLowerCase() === "dnp") return null;
  if (value.includes(":")) {
    const [minutes, seconds] = value.split(":");
    const mm = Number(minutes);
    const ss = Number(seconds);
    if (!Number.isFinite(mm)) return null;
    return mm + (Number.isFinite(ss) ? ss / 60 : 0);
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function seasonTypeOf(displayName: string): SeasonType {
  const name = displayName.toLowerCase();
  if (name.includes("preseason")) return "preseason";
  if (name.includes("playoff") || name.includes("postseason")) return "playoffs";
  if (name.includes("regular")) return "regular";
  return "other";
}

function collectStatRows(node: unknown, acc: { eventId: string; stats: string[] }[]) {
  if (Array.isArray(node)) {
    for (const item of node) collectStatRows(item, acc);
    return;
  }
  const record = asRecord(node);
  if (!record) return;
  if (typeof record.eventId === "string" && Array.isArray(record.stats)) {
    acc.push({ eventId: record.eventId, stats: record.stats.map((stat) => text(stat)) });
    return;
  }
  for (const value of Object.values(record)) collectStatRows(value, acc);
}

export function parseGameLog(payload: unknown, seasonEndYear: number): ClientGame[] {
  const root = asRecord(payload);
  if (!root) return [];
  const names = asArray(root.names).map((name) => text(name));
  const index = new Map(names.map((name, position) => [name, position]));
  const events = asRecord(root.events) ?? {};
  const seasonName = seasonLabel(seasonEndYear);
  const games: ClientGame[] = [];
  const seen = new Set<string>();

  for (const seasonType of asArray(root.seasonTypes)) {
    const block = asRecord(seasonType);
    if (!block) continue;
    const displayName = text(block.displayName);
    const kind = seasonTypeOf(displayName);
    const rows: { eventId: string; stats: string[] }[] = [];
    collectStatRows(block.categories, rows);
    for (const row of rows) {
      if (seen.has(row.eventId)) continue;
      seen.add(row.eventId);
      const meta = asRecord(events[row.eventId]) ?? {};
      const opponent = asRecord(meta.opponent) ?? {};
      const team = asRecord(meta.team) ?? {};
      const at = (stat: string) => {
        const position = index.get(stat);
        if (position == null) return null;
        return row.stats[position] ?? null;
      };
      const minutes = parseMinutes(at("minutes"));
      const points = parseCount(at("points"));
      const rebounds = parseCount(at("totalRebounds"));
      const assists = parseCount(at("assists"));
      const threes = parseCount(at("threePointFieldGoalsMade-threePointFieldGoalsAttempted"));
      const steals = parseCount(at("steals"));
      const blocks = parseCount(at("blocks"));
      const turnovers = parseCount(at("turnovers"));
      const played = minutes != null && minutes > 0;
      const atVs = text(meta.atVs);
      const home = atVs === "vs" ? true : atVs === "@" ? false : null;
      const iso = text(meta.gameDate);
      games.push({
        id: row.eventId,
        date: iso,
        etDate: toEtDate(iso),
        opp: text(opponent.displayName),
        oppAbbr: text(opponent.abbreviation),
        teamAbbr: text(team.abbreviation),
        home,
        min: played ? minutes : minutes,
        played,
        pts: played ? points : null,
        reb: played ? rebounds : null,
        ast: played ? assists : null,
        fg3m: played ? threes : null,
        stl: played ? steals : null,
        blk: played ? blocks : null,
        tov: played ? turnovers : null,
        season: seasonName,
        seasonType: kind,
        result: text(meta.gameResult) || null,
      });
    }
  }
  return games.sort((a, b) => (a.date < b.date ? 1 : -1));
}

export function countPlayoffH2H(games: ClientGame[], opponentAbbr: string | null, season: string): number {
  if (!opponentAbbr) return 0;
  return games.filter(
    (game) =>
      game.played &&
      game.seasonType === "playoffs" &&
      game.season === season &&
      canonAbbr(game.oppAbbr) === canonAbbr(opponentAbbr),
  ).length;
}

function athleteIdFromLinks(athlete: Json): string | null {
  for (const link of asArray(athlete.links)) {
    const href = text(asRecord(link)?.href);
    const match = href.match(/\/id\/(\d+)/);
    if (match) return match[1];
  }
  const direct = text(athlete.id);
  return /^\d+$/.test(direct) ? direct : null;
}

export function parseInjuries(payload: unknown): Record<string, InjuryItem[]> {
  const root = asRecord(payload);
  const grouped: Record<string, InjuryItem[]> = {};
  for (const teamBlock of asArray(root?.injuries)) {
    const team = asRecord(teamBlock);
    if (!team) continue;
    const name = text(team.displayName);
    const items: InjuryItem[] = [];
    for (const injury of asArray(team.injuries)) {
      const row = asRecord(injury);
      if (!row) continue;
      const athlete = asRecord(row.athlete) ?? {};
      const position = asRecord(athlete.position);
      const detail = text(row.shortComment) || text(row.longComment);
      items.push({
        playerId: athleteIdFromLinks(athlete),
        name: text(athlete.displayName),
        pos: position ? text(position.abbreviation) || null : null,
        status: text(row.status) || "Unknown",
        detail: detail.slice(0, 600),
        date: text(row.date) || null,
      });
    }
    grouped[name] = items;
  }
  return grouped;
}

export function parseRoster(payload: unknown): { id: string; name: string; pos: string | null; jersey: string | null }[] {
  const root = asRecord(payload);
  const players = [];
  for (const athlete of asArray(root?.athletes)) {
    const row = asRecord(athlete);
    if (!row) continue;
    const status = asRecord(row.status);
    const statusType = text(status?.type || status?.name).toLowerCase();
    if (statusType && statusType !== "active") continue;
    const id = text(row.id);
    if (!/^\d+$/.test(id)) continue;
    const position = asRecord(row.position);
    players.push({
      id,
      name: text(row.displayName || row.fullName),
      pos: position ? text(position.abbreviation) || null : null,
      jersey: text(row.jersey) || null,
    });
  }
  return players;
}

export function parseAthlete(payload: unknown): {
  id: string;
  name: string;
  pos: string | null;
  jersey: string | null;
  teamAbbr: string | null;
  teamName: string | null;
} | null {
  const root = asRecord(payload);
  const athlete = asRecord(root?.athlete) ?? root;
  if (!athlete) return null;
  const id = text(athlete.id);
  if (!/^\d+$/.test(id)) return null;
  const position = asRecord(athlete.position);
  const team = asRecord(athlete.team);
  return {
    id,
    name: text(athlete.displayName || athlete.fullName),
    pos: position ? text(position.abbreviation) || text(position.displayName) || null : null,
    jersey: text(athlete.jersey) || null,
    teamAbbr: team ? text(team.abbreviation) || null : null,
    teamName: team ? text(team.displayName) || null : null,
  };
}

export function parseScoreboard(payload: unknown): {
  seasonEndYear: number;
  games: {
    id: string;
    tip: string;
    status: string;
    state: string;
    home: { abbr: string; name: string };
    away: { abbr: string; name: string };
  }[];
} {
  const root = asRecord(payload);
  const league = asRecord(asArray(root?.leagues)[0]);
  const season = asRecord(league?.season);
  const year = Number(season?.year);
  const games = [];
  for (const event of asArray(root?.events)) {
    const row = asRecord(event);
    if (!row) continue;
    const competition = asRecord(asArray(row.competitions)[0]);
    if (!competition) continue;
    const status = asRecord(asRecord(competition.status)?.type);
    let home: { abbr: string; name: string } | null = null;
    let away: { abbr: string; name: string } | null = null;
    for (const competitor of asArray(competition.competitors)) {
      const side = asRecord(competitor);
      const team = asRecord(side?.team);
      if (!side || !team) continue;
      const entry = { abbr: text(team.abbreviation), name: text(team.displayName) };
      if (side.homeAway === "home") home = entry;
      if (side.homeAway === "away") away = entry;
    }
    if (!home || !away) continue;
    games.push({
      id: text(row.id),
      tip: text(row.date || competition.date),
      status: text(status?.shortDetail || status?.description),
      state: text(status?.state),
      home,
      away,
    });
  }
  return { seasonEndYear: Number.isFinite(year) ? year : 0, games };
}

export function parseScheduleMisses(
  payload: unknown,
  playedIds: Set<string>,
): MissedGame[] {
  const root = asRecord(payload);
  const missed: MissedGame[] = [];
  for (const event of asArray(root?.events)) {
    const row = asRecord(event);
    if (!row) continue;
    const seasonType = asRecord(row.seasonType);
    const typeId = Number(seasonType?.type ?? seasonType?.id);
    if (typeId !== 2) continue;
    const competition = asRecord(asArray(row.competitions)[0]);
    const status = asRecord(asRecord(competition?.status)?.type);
    if (!status?.completed && status?.state !== "post") continue;
    const id = text(row.id);
    if (!id || playedIds.has(id)) continue;
    let opponent = "";
    let opponentAbbr = "";
    const teamBlock = asRecord(root?.team);
    const teamId = text(teamBlock?.id);
    for (const competitor of asArray(competition?.competitors)) {
      const side = asRecord(competitor);
      const team = asRecord(side?.team);
      if (!team) continue;
      if (text(team.id) === teamId) continue;
      opponent = text(team.displayName);
      opponentAbbr = text(team.abbreviation);
    }
    const iso = text(row.date);
    missed.push({
      id,
      date: iso,
      etDate: toEtDate(iso),
      opp: opponent,
      oppAbbr: opponentAbbr,
    });
  }
  return missed.sort((a, b) => (a.date < b.date ? 1 : -1));
}

type StatBag = {
  pts: number | null;
  reb: number | null;
  ast: number | null;
  fg3m: number | null;
  tov: number | null;
  stl: number | null;
  fga: number | null;
  fta: number | null;
  orb: number | null;
  gp: number | null;
};

const EMPTY_STATS: StatBag = {
  pts: null,
  reb: null,
  ast: null,
  fg3m: null,
  tov: null,
  stl: null,
  fga: null,
  fta: null,
  orb: null,
  gp: null,
};

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readStat(names: string[], values: unknown[], stat: string): number | null {
  const index = names.indexOf(stat);
  if (index < 0) return null;
  return num(values[index]);
}

export function parseTeamDefense(payload: unknown): {
  byAbbr: Record<string, TeamDefense>;
  note: string;
} {
  const root = asRecord(payload);
  const namesByCategory = new Map<string, string[]>();
  for (const category of asArray(root?.categories)) {
    const row = asRecord(category);
    if (!row || namesByCategory.has(text(row.name))) continue;
    const names = asArray(row.names).map((name) => text(name));
    if (names.length) namesByCategory.set(text(row.name), names);
  }

  const bags: {
    abbr: string;
    name: string;
    own: StatBag;
    opp: StatBag;
  }[] = [];

  for (const teamBlock of asArray(root?.teams)) {
    const block = asRecord(teamBlock);
    const team = asRecord(block?.team);
    if (!block || !team) continue;
    const own: StatBag = { ...EMPTY_STATS };
    const opp: StatBag = { ...EMPTY_STATS };
    for (const category of asArray(block.categories)) {
      const row = asRecord(category);
      if (!row) continue;
      const names = namesByCategory.get(text(row.name)) ?? [];
      const values = asArray(row.values);
      const target = text(row.displayName).startsWith("Opponent") ? opp : text(row.displayName).startsWith("Own") ? own : null;
      if (!target) continue;
      const group = text(row.name);
      if (group === "offensive") {
        target.pts = readStat(names, values, "avgPoints");
        target.ast = readStat(names, values, "avgAssists");
        target.fg3m = readStat(names, values, "avgThreePointFieldGoalsMade");
        target.tov = readStat(names, values, "avgTurnovers");
        target.fga = readStat(names, values, "avgFieldGoalsAttempted");
        target.fta = readStat(names, values, "avgFreeThrowsAttempted");
        target.orb = readStat(names, values, "avgOffensiveRebounds");
      } else if (group === "general") {
        target.reb = readStat(names, values, "avgRebounds");
        target.gp = readStat(names, values, "gamesPlayed");
      } else if (group === "defensive") {
        target.stl = readStat(names, values, "avgSteals");
      }
    }
    bags.push({ abbr: text(team.abbreviation), name: text(team.displayName), own, opp });
  }

  const built = bags.map((bag) => {
    const ownPoss = possessions(bag.own);
    const oppPoss = possessions(bag.opp);
    const pace = ownPoss != null && oppPoss != null ? (ownPoss + oppPoss) / 2 : null;
    const drtg = pace != null && pace > 0 && bag.opp.pts != null ? (bag.opp.pts / pace) * 100 : null;
    const stats: Record<DefenseStatKey, number | null> = {
      pts: bag.opp.pts,
      reb: bag.opp.reb,
      ast: bag.opp.ast,
      fg3m: bag.opp.fg3m,
      tovForced: bag.opp.tov,
      oppStl: bag.opp.stl,
      oppFga: bag.opp.fga,
      pra: sum3(bag.opp.pts, bag.opp.reb, bag.opp.ast),
      pr: sum2(bag.opp.pts, bag.opp.reb),
      pa: sum2(bag.opp.pts, bag.opp.ast),
      ra: sum2(bag.opp.reb, bag.opp.ast),
      pace,
      drtg,
    };
    return { abbr: bag.abbr, name: bag.name, gp: bag.own.gp, stats };
  });

  const keys = Object.keys(built[0]?.stats ?? {}) as DefenseStatKey[];
  const ranks = new Map<string, Record<DefenseStatKey, number | null>>();
  for (const team of built) ranks.set(team.abbr, emptyRanks());
  for (const key of keys) {
    const order = built
      .filter((team) => team.stats[key] != null)
      .sort((a, b) => (a.stats[key]! - b.stats[key]!) || a.abbr.localeCompare(b.abbr));
    let lastValue: number | null = null;
    let lastRank = 0;
    order.forEach((team, index) => {
      const value = team.stats[key]!;
      if (lastValue == null || Math.abs(value - lastValue) > 1e-6) lastRank = index + 1;
      lastValue = value;
      ranks.get(team.abbr)![key] = lastRank;
    });
  }

  const byAbbr: Record<string, TeamDefense> = {};
  for (const team of built) {
    byAbbr[team.abbr] = {
      abbr: team.abbr,
      name: team.name,
      gp: team.gp,
      stats: team.stats,
      ranks: ranks.get(team.abbr) ?? emptyRanks(),
      teamsRanked: built.length,
    };
  }
  return {
    byAbbr,
    note: "ESPN publishes opponent box-score averages for the whole team, not by the player's position. NBA.com team defense was not reachable from this server, so there is no position split. Ranks are 1 = fewest allowed (or slowest pace / lowest estimated defensive rating). Ties share the better rank.",
  };
}

function possessions(bag: StatBag): number | null {
  if (bag.fga == null || bag.fta == null || bag.orb == null || bag.tov == null) return null;
  return bag.fga + 0.44 * bag.fta - bag.orb + bag.tov;
}

function sum2(a: number | null, b: number | null): number | null {
  if (a == null || b == null) return null;
  return a + b;
}

function sum3(a: number | null, b: number | null, c: number | null): number | null {
  if (a == null || b == null || c == null) return null;
  return a + b + c;
}

function emptyRanks(): Record<DefenseStatKey, number | null> {
  return {
    pts: null,
    reb: null,
    ast: null,
    fg3m: null,
    tovForced: null,
    oppStl: null,
    oppFga: null,
    pra: null,
    pr: null,
    pa: null,
    ra: null,
    pace: null,
    drtg: null,
  };
}

export function defenseForMarket(market: string): {
  key: DefenseStatKey;
  label: string;
  definition: string;
} {
  switch (market) {
    case "points":
      return {
        key: "pts",
        label: "Points allowed per game",
        definition: "Opponent points per game. This is the team total, not points allowed to a position.",
      };
    case "rebounds":
      return {
        key: "reb",
        label: "Opponent rebounds per game",
        definition: "Rebounds recorded by the other team per game. This is not rebounds allowed to a position.",
      };
    case "assists":
      return {
        key: "ast",
        label: "Assists allowed per game",
        definition: "Opponent assists per game. Team total, not assists allowed to a position.",
      };
    case "threes":
      return {
        key: "fg3m",
        label: "Threes allowed per game",
        definition: "Opponent three-pointers made per game. Team total, not threes allowed to a position.",
      };
    case "steals":
      return {
        key: "tovForced",
        label: "Opponent turnovers per game",
        definition: "Turnovers the opponent commits per game, which is the team environment for steals. This is not steals allowed to a position.",
      };
    case "blocks":
      return {
        key: "oppFga",
        label: "Opponent field-goal attempts per game",
        definition: "Shots the opponent takes per game. Shot volume only. Blocks allowed by position are unavailable.",
      };
    case "turnovers":
      return {
        key: "oppStl",
        label: "Opponent steals per game",
        definition: "Steals the opponent records per game. Steal pressure only. Turnovers allowed by position are unavailable.",
      };
    case "pra":
      return {
        key: "pra",
        label: "Points + rebounds + assists allowed per game",
        definition: "Sum of opponent points, rebounds, and assists per game. Three team totals added together, not a position split.",
      };
    case "pr":
      return {
        key: "pr",
        label: "Points + rebounds allowed per game",
        definition: "Sum of opponent points and rebounds per game. Team totals, not a position split.",
      };
    case "pa":
      return {
        key: "pa",
        label: "Points + assists allowed per game",
        definition: "Sum of opponent points and assists per game. Team totals, not a position split.",
      };
    case "ra":
      return {
        key: "ra",
        label: "Rebounds + assists allowed per game",
        definition: "Sum of opponent rebounds and assists per game. Team totals, not a position split.",
      };
    default:
      return {
        key: "pts",
        label: "Points allowed per game",
        definition: "Opponent points per game.",
      };
  }
}
