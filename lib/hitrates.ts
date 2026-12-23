import { gameStat } from "./markets";
import { calendarDays, canonAbbr, sameTeam } from "./names";
import type { ClientGame, MarketKey } from "./types";

export type Side = "over" | "under";
export type VenueFilter = "all" | "home" | "away";
export type RestFilter = "all" | "b2b" | "rested";

export type RateFilters = {
  venue: VenueFilter;
  minMinutes: number;
  rest: RestFilter;
  opponentAbbr?: string | null;
  season?: string | null;
};

export type RateWindow = {
  hits: number;
  misses: number;
  pushes: number;
  games: number;
  pct: number | null;
  average: number | null;
};

export type Outcome = "over" | "under" | "push";

const EMPTY: RateWindow = {
  hits: 0,
  misses: 0,
  pushes: 0,
  games: 0,
  pct: null,
  average: null,
};

export function compareToLine(value: number, line: number): Outcome {
  const diff = value - line;
  if (Math.abs(diff) < 1e-9) return "push";
  return diff > 0 ? "over" : "under";
}

export function playedRegular(games: ClientGame[], season?: string | null): ClientGame[] {
  return games
    .filter((game) => game.played && game.seasonType === "regular")
    .filter((game) => (season ? game.season === season : true))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.id.localeCompare(a.id)));
}

export function restDaysByGame(games: ClientGame[]): Map<string, number | null> {
  const rest = new Map<string, number | null>();
  const bySeason = new Map<string, ClientGame[]>();
  for (const game of playedRegular(games)) {
    const list = bySeason.get(game.season) ?? [];
    list.push(game);
    bySeason.set(game.season, list);
  }
  for (const list of bySeason.values()) {
    const ordered = list.slice().sort((a, b) => (a.etDate < b.etDate ? -1 : a.etDate > b.etDate ? 1 : a.id.localeCompare(b.id)));
    let previous: string | null = null;
    for (const game of ordered) {
      if (!previous) rest.set(game.id, null);
      else {
        const gap = calendarDays(game.etDate, previous);
        rest.set(game.id, gap == null ? null : gap - 1);
      }
      previous = game.etDate;
    }
  }
  return rest;
}

export function applyFilters(games: ClientGame[], filters: RateFilters): ClientGame[] {
  const rest = filters.rest === "all" ? null : restDaysByGame(games);
  return playedRegular(games, filters.season).filter((game) => {
    if (filters.venue === "home" && game.home !== true) return false;
    if (filters.venue === "away" && game.home !== false) return false;
    if (filters.minMinutes > 0 && (game.min == null || game.min < filters.minMinutes)) return false;
    if (filters.opponentAbbr && !sameTeam(game.oppAbbr, filters.opponentAbbr)) return false;
    if (rest) {
      const days = rest.get(game.id);
      if (days == null) return false;
      if (filters.rest === "b2b" && days !== 0) return false;
      if (filters.rest === "rested" && days < 1) return false;
    }
    return true;
  });
}

export function rateWindow(
  games: ClientGame[],
  market: MarketKey,
  line: number | null,
  side: Side,
  limit: number | null,
): RateWindow {
  const usable: number[] = [];
  for (const game of games) {
    const value = gameStat(game, market);
    if (value == null) continue;
    usable.push(value);
    if (limit != null && usable.length >= limit) break;
  }
  if (usable.length === 0) return { ...EMPTY };
  const average = usable.reduce((sum, value) => sum + value, 0) / usable.length;
  if (line == null || !Number.isFinite(line)) {
    return { hits: 0, misses: 0, pushes: 0, games: 0, pct: null, average };
  }
  let hits = 0;
  let misses = 0;
  let pushes = 0;
  for (const value of usable) {
    const outcome = compareToLine(value, line);
    if (outcome === "push") pushes += 1;
    else if (outcome === side) hits += 1;
    else misses += 1;
  }
  const sample = hits + misses + pushes;
  return {
    hits,
    misses,
    pushes,
    games: sample,
    pct: (hits / sample) * 100,
    average,
  };
}

export type HitSummary = {
  l5: RateWindow;
  l10: RateWindow;
  l20: RateWindow;
  season: RateWindow;
  h2h: RateWindow;
  h2hLast: RateWindow;
  streak: string;
};

export function summarize(
  games: ClientGame[],
  market: MarketKey,
  line: number | null,
  side: Side,
  filters: RateFilters,
  currentSeason: string,
  opponentAbbr: string | null,
): HitSummary {
  const current = applyFilters(games, { ...filters, season: currentSeason });
  const h2h = opponentAbbr
    ? applyFilters(games, { ...filters, season: currentSeason, opponentAbbr })
    : [];
  const lastSeason = previousSeasonLabel(currentSeason);
  const h2hLast =
    opponentAbbr && lastSeason
      ? applyFilters(games, { ...filters, season: lastSeason, opponentAbbr })
      : [];
  return {
    l5: rateWindow(current, market, line, side, 5),
    l10: rateWindow(current, market, line, side, 10),
    l20: rateWindow(current, market, line, side, 20),
    season: rateWindow(current, market, line, side, null),
    h2h: rateWindow(h2h, market, line, side, null),
    h2hLast: rateWindow(h2hLast, market, line, side, null),
    streak: streakLabel(current, market, line),
  };
}

export function previousSeasonLabel(season: string): string | null {
  const match = season.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const end = Number(match[1]) + 1;
  const previousEnd = end - 1;
  return `${previousEnd - 1}-${String(previousEnd).slice(2)}`;
}

export function streakLabel(games: ClientGame[], market: MarketKey, line: number | null): string {
  if (line == null) return "—";
  let kind: Outcome | null = null;
  let count = 0;
  for (const game of games) {
    const value = gameStat(game, market);
    if (value == null) continue;
    const outcome = compareToLine(value, line);
    if (kind == null) {
      kind = outcome;
      count = 1;
      continue;
    }
    if (outcome !== kind) break;
    count += 1;
  }
  if (kind == null) return "—";
  if (kind === "push") return "P";
  return `${kind === "over" ? "O" : "U"}${count}`;
}

export function chartGames(
  games: ClientGame[],
  market: MarketKey,
  filters: RateFilters,
  currentSeason: string,
  limit: number,
): ClientGame[] {
  const rows = applyFilters(games, { ...filters, season: currentSeason })
    .filter((game) => gameStat(game, market) != null)
    .slice(0, limit);
  return rows.reverse();
}

export function excludedCounts(
  games: ClientGame[],
  currentSeason: string,
  filters: RateFilters,
): { played: number; venue: number; minutes: number; rest: number } {
  const base = playedRegular(games, currentSeason);
  const venue = applyFilters(games, { ...filters, season: currentSeason, minMinutes: 0, rest: "all" });
  const minutes = applyFilters(games, { ...filters, season: currentSeason, rest: "all" });
  const full = applyFilters(games, { ...filters, season: currentSeason });
  return {
    played: base.length,
    venue: base.length - venue.length,
    minutes: venue.length - minutes.length,
    rest: minutes.length - full.length,
  };
}

export function averageOf(values: Array<number | null>): number | null {
  const nums = values.filter((value): value is number => value != null && Number.isFinite(value));
  if (nums.length === 0) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

export function h2hOpponentCanon(abbr: string | null | undefined): string {
  return canonAbbr(abbr);
}
