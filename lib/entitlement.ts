import { currentAccount } from "./accounts";
import type { ClientGame, TeamDefense } from "./types";

export function paywallEnabled(): boolean {
  const value = (process.env.PAYWALL_ENABLED ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "on" || value === "yes";
}

export function marketIsFree(market: string): boolean {
  return market === "points";
}

export async function viewerIsPro(request: Request): Promise<boolean> {
  if (!paywallEnabled()) return true;
  const account = await currentAccount(request);
  return account?.pro === true;
}

export function upgradePayload(market: string) {
  return {
    locked: true,
    market,
    error: "That market is on Pro. Free includes NBA points only.",
    upgrade: "/pricing",
  };
}

export function lockGame(game: ClientGame): ClientGame {
  return { ...game, reb: null, ast: null, fg3m: null, stl: null, blk: null, tov: null };
}

export function lockDefense<T extends TeamDefense>(team: T): T {
  const stats = { ...team.stats };
  const ranks = { ...team.ranks };
  for (const key of Object.keys(stats) as (keyof typeof stats)[]) {
    if (key === "pts") continue;
    stats[key] = null;
    ranks[key] = null;
  }
  return { ...team, stats, ranks };
}
