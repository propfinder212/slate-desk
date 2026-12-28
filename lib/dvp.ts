import rawDvp from "./dvp-data.json";
import { espnAbbr } from "./names";

export type RawDvpRow = {
  pos: "PG" | "SG" | "SF" | "PF" | "C";
  team: string;
  pts: number;
  fg: number;
  fg3m: number;
  reb: number;
  ast: number;
  to: number;
  pts_pr: number;
  reb_pr: number;
  ast_pr: number;
  fg3m_pr: number;
};

export type DvpStatKey = "pts" | "reb" | "ast" | "fg3m" | "to" | "fg";

export type TeamDefenseRank = {
  val: number;
  /** 1 = highest in NBA (most allowed / most forced) */
  rkHigh: number;
  /** 1 = lowest in NBA (fewest allowed / fewest forced) */
  rkLow: number;
};

export type PositionDvp = {
  pos: "PG" | "SG" | "SF" | "PF" | "C";
  pts: number;
  reb: number;
  ast: number;
  fg3m: number;
  fg: number;
  /** 1 = toughest (fewest allowed), 30 = softest (most allowed) */
  ptsPr: number;
  rebPr: number;
  astPr: number;
  fg3mPr: number;
};

export type TeamDvpBundle = {
  ranks: Record<DvpStatKey, TeamDefenseRank>;
  positions: PositionDvp[];
  byPos: Partial<Record<"PG" | "SG" | "SF" | "PF" | "C", PositionDvp>>;
};

const DVP_TEAM_MAP: Record<string, string> = {
  UTAH: "UTA",
  WSH: "WAS",
  NO: "NO",
  GS: "GS",
  SA: "SA",
  NY: "NY",
  PHX: "PHX",
};

const POS_ORDER: readonly ("PG" | "SG" | "SF" | "PF" | "C")[] = ["PG", "SG", "SF", "PF", "C"];
const STAT_KEYS: readonly DvpStatKey[] = ["pts", "reb", "ast", "fg3m", "to", "fg"];

type TeamTotals = Record<DvpStatKey, number>;

let cachedIndex: {
  byTeam: Map<string, RawDvpRow[]>;
  totals: Map<string, TeamTotals>;
  orderedByStat: Record<DvpStatKey, string[]>;
} | null = null;

function getIndex() {
  if (cachedIndex) return cachedIndex;
  const rows = rawDvp as RawDvpRow[];
  const byTeam = new Map<string, RawDvpRow[]>();
  for (const row of rows) {
    const list = byTeam.get(row.team) ?? [];
    list.push(row);
    byTeam.set(row.team, list);
  }
  const totals = new Map<string, TeamTotals>();
  for (const [team, list] of byTeam) {
    const n = Math.max(list.length, 1);
    totals.set(team, {
      pts: Math.round(list.reduce((s, r) => s + r.pts, 0) * 10) / 10,
      reb: Math.round(list.reduce((s, r) => s + r.reb, 0) * 10) / 10,
      ast: Math.round(list.reduce((s, r) => s + r.ast, 0) * 10) / 10,
      fg3m: Math.round(list.reduce((s, r) => s + r.fg3m, 0) * 10) / 10,
      to: Math.round(list.reduce((s, r) => s + r.to, 0) * 10) / 10,
      fg: Math.round((list.reduce((s, r) => s + r.fg, 0) / n) * 10) / 10,
    });
  }
  const teams = [...totals.keys()];
  const orderedByStat = {} as Record<DvpStatKey, string[]>;
  for (const stat of STAT_KEYS) {
    orderedByStat[stat] = [...teams].sort((a, b) => totals.get(b)![stat] - totals.get(a)![stat]);
  }
  cachedIndex = { byTeam, totals, orderedByStat };
  return cachedIndex;
}

export function loadTeamDvp(oppAbbr: string): TeamDvpBundle | null {
  const norm = espnAbbr(oppAbbr);
  const dvpKey = DVP_TEAM_MAP[norm] ?? norm;
  const idx = getIndex();
  const teamTotals = idx.totals.get(dvpKey);
  const rawRows = idx.byTeam.get(dvpKey);
  if (!teamTotals || !rawRows) return null;

  const ranks = {} as Record<DvpStatKey, TeamDefenseRank>;
  for (const stat of STAT_KEYS) {
    const ordered = idx.orderedByStat[stat];
    const rkHigh = ordered.indexOf(dvpKey) + 1;
    ranks[stat] = {
      val: teamTotals[stat],
      rkHigh,
      rkLow: ordered.length + 1 - rkHigh,
    };
  }

  const byPos: Partial<Record<"PG" | "SG" | "SF" | "PF" | "C", PositionDvp>> = {};
  for (const r of rawRows) {
    byPos[r.pos] = {
      pos: r.pos,
      pts: r.pts,
      reb: r.reb,
      ast: r.ast,
      fg3m: r.fg3m,
      fg: r.fg,
      ptsPr: r.pts_pr,
      rebPr: r.reb_pr,
      astPr: r.ast_pr,
      fg3mPr: r.fg3m_pr,
    };
  }
  const positions = POS_ORDER.map((pos) => byPos[pos]).filter((v): v is PositionDvp => Boolean(v));
  return { ranks, positions, byPos };
}
