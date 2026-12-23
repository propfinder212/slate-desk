export const SPORTS = [
  { id: "nba", label: "NBA", tier: "free", research: true, providerPath: null },
  { id: "nfl", label: "NFL", tier: "pro", research: false, providerPath: "/nfl/v1/games" },
  { id: "mlb", label: "MLB", tier: "pro", research: false, providerPath: "/mlb/v1/games" },
  { id: "nhl", label: "NHL", tier: "pro", research: false, providerPath: "/nhl/v1/games" },
  { id: "wnba", label: "WNBA", tier: "pro", research: false, providerPath: "/wnba/v1/games" },
  { id: "ncaab", label: "NCAA basketball", tier: "pro", research: false, providerPath: "/ncaab/v1/games" },
  { id: "ncaaf", label: "NCAA football", tier: "pro", research: false, providerPath: "/ncaaf/v1/games" },
] as const;

export type SportId = (typeof SPORTS)[number]["id"];

export function sportById(id: string): (typeof SPORTS)[number] | null {
  return SPORTS.find((sport) => sport.id === id) ?? null;
}
