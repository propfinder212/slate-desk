import { cached, mapPool } from "./cache";
import { getJson } from "./http";
import { seasonLabel } from "./names";
import {
  countPlayoffH2H,
  parseAthlete,
  parseGameLog,
  parseInjuries,
  parseRoster,
  parseScheduleMisses,
  parseScoreboard,
  parseTeamDefense,
} from "./parse";
import type { ClientGame, InjuryItem, MissedGame, TeamDefense } from "./types";

const MINUTE = 60 * 1000;

export async function loadScoreboard(date: string) {
  const stamp = date.replaceAll("-", "");
  const result = await cached(`espn:scoreboard:${stamp}`, 2 * MINUTE, async () => {
    const { json } = await getJson<unknown>(
      `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates=${stamp}`,
    );
    return parseScoreboard(json);
  });
  return result;
}

export async function loadInjuries() {
  return cached("espn:injuries", 10 * MINUTE, async () => {
    const { json } = await getJson<unknown>("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/injuries");
    return parseInjuries(json);
  });
}

export async function loadDefense(seasonEndYear: number) {
  return cached(`espn:defense:${seasonEndYear}`, 60 * MINUTE, async () => {
    const { json } = await getJson<unknown>(
      `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/statistics/byteam?region=us&lang=en&contentorigin=espn&limit=40&season=${seasonEndYear}&seasontype=2`,
    );
    return parseTeamDefense(json);
  });
}

export async function loadRoster(abbr: string) {
  const key = abbr.toLowerCase();
  return cached(`espn:roster:${key}`, 6 * 60 * MINUTE, async () => {
    const { json } = await getJson<unknown>(
      `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${encodeURIComponent(key)}/roster`,
    );
    return parseRoster(json);
  });
}

export async function loadAthlete(id: string) {
  return cached(`espn:athlete:${id}`, 6 * 60 * MINUTE, async () => {
    const { json } = await getJson<unknown>(
      `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${id}`,
    );
    return parseAthlete(json);
  });
}

export async function loadPlayerGames(id: string, seasonEndYear: number): Promise<{ games: ClientGame[]; updatedAt: string }> {
  const ttl = seasonEndYear >= currentRoughYear() ? 15 * MINUTE : 12 * 60 * MINUTE;
  const result = await cached(`espn:log:${id}:${seasonEndYear}`, ttl, async () => {
    const { json } = await getJson<unknown>(
      `https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/${id}/gamelog?season=${seasonEndYear}`,
    );
    return parseGameLog(json, seasonEndYear);
  });
  return { games: result.value, updatedAt: result.updatedAt };
}

function currentRoughYear(): number {
  const now = new Date();
  return now.getUTCMonth() >= 7 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
}

export async function loadMissedGames(abbr: string, seasonEndYear: number, games: ClientGame[]): Promise<MissedGame[]> {
  const key = abbr.toLowerCase();
  const schedule = await cached(`espn:schedule:${key}:${seasonEndYear}`, 30 * MINUTE, async () => {
    const { json } = await getJson<unknown>(
      `https://site.api.espn.com/apis/site/v2/sports/basketball/nba/teams/${encodeURIComponent(key)}/schedule?season=${seasonEndYear}`,
    );
    return json;
  });
  const played = new Set(
    games.filter((game) => game.played && game.season === seasonLabel(seasonEndYear) && sameAbbr(game.teamAbbr, abbr)).map((game) => game.id),
  );
  return parseScheduleMisses(schedule.value, played);
}

function sameAbbr(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export async function searchPlayers(query: string) {
  const { json } = await getJson<unknown>(
    `https://site.web.api.espn.com/apis/common/v3/search?query=${encodeURIComponent(query)}&limit=8&type=player`,
  );
  const root = json as { items?: unknown[] };
  const hits = [];
  for (const item of root.items ?? []) {
    const row = item as {
      id?: string;
      displayName?: string;
      league?: string;
      sport?: string;
      team?: { displayName?: string };
      position?: { abbreviation?: string };
    };
    if (row.league !== "nba" || row.sport !== "basketball") continue;
    if (!row.id || !/^\d+$/.test(row.id) || !row.displayName) continue;
    hits.push({
      id: row.id,
      name: row.displayName,
      team: row.team?.displayName ?? null,
      pos: row.position?.abbreviation ?? null,
    });
  }
  return hits;
}

export async function loadRosters(abbrs: string[]) {
  const unique = [...new Set(abbrs.map((abbr) => abbr.toLowerCase()))];
  const rows = await mapPool(unique, 6, async (abbr) => {
    try {
      const roster = await loadRoster(abbr);
      return { abbr: abbr.toUpperCase(), players: roster.value, updatedAt: roster.updatedAt };
    } catch {
      return { abbr: abbr.toUpperCase(), players: [], updatedAt: null as string | null };
    }
  });
  return rows;
}

export function playoffNote(games: ClientGame[], opponent: string | null, season: string): string | null {
  const count = countPlayoffH2H(games, opponent, season);
  if (count === 0) return null;
  return `${count} playoff game${count === 1 ? "" : "s"} against this opponent ${count === 1 ? "is" : "are"} excluded from H2H.`;
}

export type InjuryMap = Record<string, InjuryItem[]>;

export function injuriesForTeam(injuries: InjuryMap, teamName: string): InjuryItem[] {
  return injuries[teamName] ?? [];
}

export { parseTeamDefense };
export type { TeamDefense };
