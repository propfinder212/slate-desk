import type { ClientGame } from "./types";

export function isOut(status: string | null | undefined): boolean {
  if (!status) return false;
  return /^out\b/i.test(status.trim());
}

/** Nearest half point. 25.4 becomes 25.5, 25.2 becomes 25. */
export function estimateLine(average: number | null | undefined): number | null {
  if (average == null || !Number.isFinite(average)) return null;
  return Math.round(average * 2) / 2;
}

export function averageMinutes(games: ClientGame[], season: string): number | null {
  const played = games.filter(
    (game) => game.played && game.season === season && game.seasonType === "regular" && game.min != null && game.min > 0,
  );
  if (played.length === 0) return null;
  return played.reduce((sum, game) => sum + (game.min ?? 0), 0) / played.length;
}
