import { MARKET_KEYS, type ClientGame, type MarketKey } from "./types";

export { MARKET_KEYS };

export const MARKET_LABEL: Record<MarketKey, string> = {
  points: "Points",
  rebounds: "Rebounds",
  assists: "Assists",
  threes: "3PM",
  pra: "PRA",
  pr: "P+R",
  pa: "P+A",
  ra: "R+A",
  steals: "Steals",
  blocks: "Blocks",
  turnovers: "Turnovers",
};

export const MARKET_SHORT: Record<MarketKey, string> = {
  points: "PTS",
  rebounds: "REB",
  assists: "AST",
  threes: "3PM",
  pra: "PRA",
  pr: "P+R",
  pa: "P+A",
  ra: "R+A",
  steals: "STL",
  blocks: "BLK",
  turnovers: "TO",
};

export const ODDS_MARKET: Record<MarketKey, string> = {
  points: "player_points",
  rebounds: "player_rebounds",
  assists: "player_assists",
  threes: "player_threes",
  pra: "player_points_rebounds_assists",
  pr: "player_points_rebounds",
  pa: "player_points_assists",
  ra: "player_rebounds_assists",
  steals: "player_steals",
  blocks: "player_blocks",
  turnovers: "player_turnovers",
};

const ODDS_TO_MARKET = new Map<string, MarketKey>(
  Object.entries(ODDS_MARKET).map(([market, key]) => [key, market as MarketKey]),
);

export function marketFromOddsKey(key: string): MarketKey | null {
  return ODDS_TO_MARKET.get(key) ?? null;
}

export const DEFAULT_BOOK = "fanatics";

export function isMarketKey(value: string): value is MarketKey {
  return Object.prototype.hasOwnProperty.call(MARKET_LABEL, value);
}

function add(parts: Array<number | null>): number | null {
  if (parts.some((part) => part == null)) return null;
  return (parts as number[]).reduce((sum, part) => sum + part, 0);
}

export function gameStat(game: ClientGame, market: MarketKey): number | null {
  switch (market) {
    case "points":
      return game.pts;
    case "rebounds":
      return game.reb;
    case "assists":
      return game.ast;
    case "threes":
      return game.fg3m;
    case "steals":
      return game.stl;
    case "blocks":
      return game.blk;
    case "turnovers":
      return game.tov;
    case "pra":
      return add([game.pts, game.reb, game.ast]);
    case "pr":
      return add([game.pts, game.reb]);
    case "pa":
      return add([game.pts, game.ast]);
    case "ra":
      return add([game.reb, game.ast]);
  }
}
