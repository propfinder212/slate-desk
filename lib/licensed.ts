import { cached } from "./cache";
import { HttpError } from "./http";
import { sportById, type SportId } from "./sports";

export type LicensedGame = {
  id: string;
  away: string;
  home: string;
  start: string | null;
};

export type LicensedSlate = {
  sport: SportId;
  provider: "balldontlie";
  configured: boolean;
  games: LicensedGame[];
  error: string | null;
};

export function licensedConfigured(): boolean {
  return (process.env.BALLDONTLIE_API_KEY?.trim() ?? "") !== "";
}

function teamName(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const team = value as { full_name?: unknown; name?: unknown; abbreviation?: unknown };
  if (typeof team.full_name === "string" && team.full_name.trim()) return team.full_name.trim();
  if (typeof team.name === "string" && team.name.trim()) return team.name.trim();
  if (typeof team.abbreviation === "string" && team.abbreviation.trim()) return team.abbreviation.trim();
  return null;
}

function parseGames(payload: unknown): LicensedGame[] {
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const games: LicensedGame[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const game = row as { id?: unknown; date?: unknown; datetime?: unknown; home_team?: unknown; visitor_team?: unknown };
    const home = teamName(game.home_team);
    const away = teamName(game.visitor_team);
    if (home == null || away == null || (typeof game.id !== "number" && typeof game.id !== "string")) continue;
    const start = typeof game.datetime === "string" ? game.datetime : typeof game.date === "string" ? game.date : null;
    games.push({ id: String(game.id), away, home, start });
  }
  return games;
}

export async function licensedGames(sportId: SportId, date: string): Promise<LicensedSlate> {
  const sport = sportById(sportId);
  const empty = (error: string | null, configured: boolean): LicensedSlate => ({
    sport: sportId,
    provider: "balldontlie",
    configured,
    games: [],
    error,
  });
  if (!sport?.providerPath) return empty("This sport does not use the licensed feed.", false);
  if (!licensedConfigured()) {
    return empty("No licensed feed is configured. This sport stays marked coming soon. No schedule is invented.", false);
  }
  const key = process.env.BALLDONTLIE_API_KEY?.trim() ?? "";
  try {
    const result = await cached(`bdl:${sportId}:${date}`, 30 * 60 * 1000, async () => {
      const url = new URL(`https://api.balldontlie.io${sport.providerPath}`);
      url.searchParams.append("dates[]", date);
      url.searchParams.set("per_page", "100");
      if (url.hostname !== "api.balldontlie.io") throw new Error("Blocked request host");
      const response = await fetch(url, {
        headers: { accept: "application/json", authorization: key },
        signal: AbortSignal.timeout(20000),
        cache: "no-store",
      });
      if (!response.ok) {
        throw new HttpError(response.status, `Request failed (${response.status})`);
      }
      return parseGames(await response.json());
    });
    return { sport: sportId, provider: "balldontlie", configured: true, games: result.value, error: null };
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 0;
    if (status === 401 || status === 403) return empty("The licensed data key was rejected for this sport.", true);
    if (status === 429) return empty("The licensed data provider rate limit was hit. No schedule is shown.", true);
    return empty("The licensed schedule is unavailable right now. No games are invented.", true);
  }
}
