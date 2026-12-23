export const MARKET_KEYS = [
  "points",
  "rebounds",
  "assists",
  "threes",
  "pra",
  "pr",
  "pa",
  "ra",
  "steals",
  "blocks",
  "turnovers",
] as const;

export type MarketKey = (typeof MARKET_KEYS)[number];

export type SeasonType = "regular" | "preseason" | "playoffs" | "other";

export type ClientGame = {
  id: string;
  date: string;
  etDate: string;
  opp: string;
  oppAbbr: string;
  teamAbbr: string;
  home: boolean | null;
  min: number | null;
  played: boolean;
  pts: number | null;
  reb: number | null;
  ast: number | null;
  fg3m: number | null;
  stl: number | null;
  blk: number | null;
  tov: number | null;
  season: string;
  seasonType: SeasonType;
  result: string | null;
};

export type MissedGame = {
  id: string;
  date: string;
  etDate: string;
  opp: string;
  oppAbbr: string;
};

export type BookOffer = {
  book: string;
  title: string;
  line: number;
  overPrice: number | null;
  underPrice: number | null;
  updatedAt: string | null;
};

export type InjuryItem = {
  playerId: string | null;
  name: string;
  pos: string | null;
  status: string;
  detail: string;
  date: string | null;
};

export type DefenseStatKey =
  | "pts"
  | "reb"
  | "ast"
  | "fg3m"
  | "tovForced"
  | "oppStl"
  | "oppFga"
  | "pra"
  | "pr"
  | "pa"
  | "ra"
  | "pace"
  | "drtg";

export type TeamDefense = {
  abbr: string;
  name: string;
  gp: number | null;
  stats: Record<DefenseStatKey, number | null>;
  ranks: Record<DefenseStatKey, number | null>;
  teamsRanked: number;
};

export type SlatePlayer = {
  id: string;
  name: string;
  pos: string | null;
  jersey: string | null;
  teamAbbr: string;
  teamName: string;
  opponentAbbr: string;
  opponentName: string;
  home: boolean;
  gameId: string;
  tip: string;
  injury: { status: string; detail: string } | null;
  offers: Partial<Record<MarketKey, BookOffer[]>>;
};

export type SlateGame = {
  id: string;
  tip: string;
  status: string;
  home: { abbr: string; name: string };
  away: { abbr: string; name: string };
};

export type OddsMeta = {
  configured: boolean;
  error: string | null;
  updatedAt: string | null;
  requestsRemaining: number | null;
  fanaticsSeen: boolean;
  books: { key: string; title: string }[];
  coverage: Record<MarketKey, { fanatics: number; anyBook: number }>;
  unmatched: { playerName: string; market: MarketKey; bookTitle: string; game: string }[];
};

export type SourceStamp = {
  label: string;
  updatedAt: string | null;
};

export type SlateResponse = {
  date: string;
  season: string;
  seasonEndYear: number;
  games: SlateGame[];
  players: SlatePlayer[];
  missingRosters: string[];
  injuries: Record<string, InjuryItem[]>;
  defense: Record<string, TeamDefense>;
  defenseNote: string;
  odds: OddsMeta;
  sources: {
    scoreboard: SourceStamp;
    injuries: SourceStamp;
    defense: SourceStamp;
    odds: SourceStamp;
  };
};

export type LogBundle = {
  id: string;
  games: ClientGame[];
  error: string | null;
  updatedAt: string | null;
  playoffH2HNote: string | null;
};

export type TeammateSplit = {
  id: string;
  name: string;
  status: string;
  minutesPerGame: number | null;
  gamesPlayed: number;
  flagged: boolean;
  withGameIds: string[];
  withoutGameIds: string[];
  note: string;
};

export type PlayerResponse = {
  id: string;
  name: string;
  season: string;
  pos: string | null;
  jersey: string | null;
  teamAbbr: string | null;
  teamName: string | null;
  opponentAbbr: string | null;
  opponentName: string | null;
  home: boolean | null;
  gameId: string | null;
  tip: string | null;
  gameStatus: string | null;
  games: ClientGame[];
  missed: MissedGame[] | null;
  missedNote: string;
  playoffH2HNote: string | null;
  injuries: { team: InjuryItem[]; opponent: InjuryItem[] };
  defense: TeamDefense | null;
  defenseNote: string;
  splits: TeammateSplit[];
  splitNote: string;
  offers: Partial<Record<MarketKey, BookOffer[]>>;
  odds: Pick<OddsMeta, "configured" | "error" | "updatedAt" | "fanaticsSeen" | "books" | "requestsRemaining">;
  sources: {
    logs: SourceStamp;
    injuries: SourceStamp;
    defense: SourceStamp;
    odds: SourceStamp;
  };
};

export type SearchHit = {
  id: string;
  name: string;
  team: string | null;
  pos: string | null;
};
