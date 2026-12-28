import { cached, mapPool } from "./cache";
import { loadTeamDvp, type DvpStatKey, type PositionDvp, type TeamDefenseRank } from "./dvp";
import { loadInjuries, loadPlayerGames, loadRoster, loadScoreboard } from "./espn";
import { defaultLine } from "./benchmark";
import { buildLines, type PostedLine } from "./lines";
import { espnAbbr, normName, normTeamName, sameTeam } from "./names";
import type { ClientGame, InjuryItem, MarketKey, SlateGame } from "./types";

export type XRayMarketKey = "points" | "rebounds" | "assists" | "threes" | "pr" | "pa" | "pra";

export type XRayTeamInfo = {
  abbr: string;
  name: string;
  shortName: string;
  logo: string;
};

export type XRayPropRow = {
  playerId: string;
  name: string;
  shortName: string;
  pos: string;
  headshot: string;
  market: XRayMarketKey;
  propLabel: string;
  line: number;
  price: number | null;
  bookTitle: string;
  isEstimated: boolean;
  sznAvg: number;
  l5Hits: number;
  l5N: number;
  l10Hits: number;
  l10N: number;
  sznHits: number;
  sznN: number;
  l10Chrono: number[];
  mpgL10: number;
  mpgSzn: number;
  minDelta: number;
};

export type XRayHeroKpis = {
  formMain: string;
  formSub: string;
  minMain: string;
  minTone: "green" | "amber";
  minSub1: string;
  minSub2: string;
  edgeMain: string;
  edgeTone: "green" | "red" | "neutral";
  edgeSub1: string;
  edgeSub2: string;
};

export type XRayEdge = {
  kind: "soft" | "trap";
  pos: string;
  stat: string;
  title: string;
  rank: number;
  val: number;
  unit: string;
  verb: string;
  who: string;
};

export type XRayInjuryChip = {
  badge: "OUT" | "QUEST" | "DOUBT" | "SUSP";
  name: string;
  tag: string;
};

export type XRayInjuryTeam = {
  team: XRayTeamInfo;
  healthy: boolean;
  chips: XRayInjuryChip[];
  moreCount: number;
};

export type XRayCardData = {
  date: string;
  side: "away" | "home";
  gameId: string;
  tip: string;
  tipLabel: string;
  awayTeam: XRayTeamInfo;
  homeTeam: XRayTeamInfo;
  offTeam: XRayTeamInfo;
  defTeam: XRayTeamInfo;
  headlineLines: [string, string];
  hero: XRayPropRow;
  heroKpis: XRayHeroKpis;
  props: XRayPropRow[];
  edges: XRayEdge[];
  fullDvp: PositionDvp[];
  injuries: XRayInjuryTeam[];
  bottomLine: {
    lead: string;
    backup: string | null;
    caveat: string;
  };
  linesSource: {
    live: boolean;
    providerLabel: string | null;
    fanaticsSeen: boolean;
    note: string | null;
  };
  updatedAt: string;
};

export type XRayApiResponse = {
  date: string;
  games: SlateGame[];
  card: XRayCardData | null;
  error: string | null;
};

const XRAY_MARKETS: readonly XRayMarketKey[] = [
  "points",
  "rebounds",
  "assists",
  "threes",
  "pr",
  "pa",
  "pra",
];

const PROP_DISPLAY: Record<XRayMarketKey, string> = {
  points: "Points",
  rebounds: "Rebounds",
  assists: "Assists",
  threes: "Threes",
  pr: "P+R",
  pa: "P+A",
  pra: "PRA",
};

const ESPN_LOGO_SLUG: Record<string, string> = {
  NO: "no",
  NOP: "no",
  UTAH: "utah",
  UTA: "utah",
  GS: "gs",
  GSW: "gs",
  NY: "ny",
  NYK: "ny",
  SA: "sa",
  SAS: "sa",
  WSH: "wsh",
  WAS: "wsh",
  PHX: "phx",
  BKN: "bkn",
  CHA: "cha",
};

function teamLogoUrl(abbr: string): string {
  const norm = espnAbbr(abbr);
  const slug = ESPN_LOGO_SLUG[norm] ?? norm.toLowerCase();
  return `https://a.espncdn.com/i/teamlogos/nba/500/${slug}.png`;
}

function teamShortName(fullName: string, fallbackAbbr: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return fallbackAbbr;
  if (parts.length >= 2 && parts[parts.length - 2].toLowerCase() === "trail") {
    return "Trail Blazers";
  }
  return parts[parts.length - 1];
}

function makeTeamInfo(abbr: string, name: string): XRayTeamInfo {
  const norm = espnAbbr(abbr);
  return {
    abbr: norm,
    name,
    shortName: teamShortName(name, norm),
    logo: teamLogoUrl(norm),
  };
}

export function formatEtTipLabel(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "TBD ET";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(dt);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday").toUpperCase()} ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()} ET`;
}

export function formatAmericanOdds(price: number | null): string {
  if (price == null || !Number.isFinite(price)) return "Est.";
  return price > 0 ? `+${price}` : String(price);
}

function lastName(fullName: string): string {
  const suffixes = new Set(["JR.", "JR", "SR.", "SR", "II", "III", "IV"]);
  const parts = fullName.trim().split(/\s+/);
  while (parts.length > 1 && suffixes.has(parts[parts.length - 1].toUpperCase())) {
    parts.pop();
  }
  return parts[parts.length - 1] ?? fullName;
}

function splitHeadline(text: string): [string, string] {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [words[0] ?? "", ""];
  let bestIdx = 1;
  let bestMax = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const m = Math.max(a.length, b.length);
    if (m < bestMax) {
      bestMax = m;
      bestIdx = i;
    }
  }
  return [words.slice(0, bestIdx).join(" "), words.slice(bestIdx).join(" ")];
}

function metricValue(g: ClientGame, market: XRayMarketKey): number | null {
  switch (market) {
    case "points":
      return g.pts;
    case "rebounds":
      return g.reb;
    case "assists":
      return g.ast;
    case "threes":
      return g.fg3m;
    case "pr":
      return g.pts != null && g.reb != null ? g.pts + g.reb : null;
    case "pa":
      return g.pts != null && g.ast != null ? g.pts + g.ast : null;
    case "pra":
      return g.pts != null && g.reb != null && g.ast != null ? g.pts + g.reb + g.ast : null;
  }
}

function shortInjuryTag(detail: string): string {
  const text = (detail || "").trim();
  if (!text) return "Listed";
  const lower = text.toLowerCase();
  if (lower.includes("g league") || lower.includes("g-league")) return "G League";
  const keywords: [string, string][] = [
    ["knee", "Knee"],
    ["ankle", "Ankle"],
    ["hamstring", "Hamstring"],
    ["calf", "Calf"],
    ["achilles", "Achilles"],
    ["shoulder", "Shoulder"],
    ["back", "Back"],
    ["hip", "Hip"],
    ["groin", "Groin"],
    ["foot", "Foot"],
    ["toe", "Toe"],
    ["wrist", "Wrist"],
    ["hand", "Hand"],
    ["thumb", "Thumb"],
    ["finger", "Finger"],
    ["elbow", "Elbow"],
    ["quad", "Quad"],
    ["shin", "Shin"],
    ["lower leg", "Lower leg"],
    ["illness", "Illness"],
    ["concussion", "Concussion"],
    ["personal", "Personal"],
    ["rest", "Rest"],
    ["acl", "ACL"],
    ["surgery", "Surgery"],
  ];
  for (const [needle, label] of keywords) {
    if (lower.includes(needle)) {
      return lower.includes("surgery") && label !== "Surgery" ? `${label} surgery` : label;
    }
  }
  const clean = text.replace(/\s+/g, " ").slice(0, 18);
  return clean.length < text.length ? `${clean}…` : clean;
}

function normalizeInjuryBadge(status: string): XRayInjuryChip["badge"] | null {
  const u = status.trim().toUpperCase();
  if (u === "OUT") return "OUT";
  if (u.startsWith("DOUBT")) return "DOUBT";
  if (u.startsWith("QUEST") || u.includes("DAY-TO-DAY") || u.includes("DAY TO DAY")) return "QUEST";
  if (u.startsWith("SUSP")) return "SUSP";
  return null;
}

function playerPositions(pos: string, ppg: number, rpg: number, apg: number): ("PG" | "SG" | "SF" | "PF" | "C")[] {
  const p = (pos || "").toUpperCase();
  if (p === "PG" || p === "SG" || p === "SF" || p === "PF" || p === "C") return [p];
  if (p === "G") return apg >= 4.2 ? ["PG", "SG"] : ["SG", "PG"];
  if (p === "F") return rpg >= 6.5 ? ["PF", "SF"] : ["SF", "PF"];
  if (p === "G-F" || p === "F-G") return ["SG", "SF"];
  if (p === "F-C" || p === "C-F") return ["PF", "C"];
  return ppg >= 14 ? ["SG", "SF"] : ["SF", "PF"];
}

type EnrichedPlayer = {
  id: string;
  name: string;
  shortName: string;
  pos: string;
  headshot: string;
  games: ClientGame[];
  ppg: number;
  rpg: number;
  apg: number;
  tpmPg: number;
  mpgL5: number;
  mpgL10: number;
  mpgSzn: number;
};

type ScoredCandidate = {
  player: EnrichedPlayer;
  market: XRayMarketKey;
  line: number;
  price: number | null;
  bookTitle: string;
  isEstimated: boolean;
  sznAvg: number;
  l5Hits: number;
  l5N: number;
  l10Hits: number;
  l10N: number;
  sznHits: number;
  sznN: number;
  l10Chrono: number[];
  score: number;
};

function toPropRow(c: ScoredCandidate): XRayPropRow {
  const p = c.player;
  const lineStr = Number.isInteger(c.line) ? String(c.line) : String(c.line);
  return {
    playerId: p.id,
    name: p.name,
    shortName: p.shortName,
    pos: p.pos,
    headshot: p.headshot,
    market: c.market,
    propLabel: `O${lineStr} ${PROP_DISPLAY[c.market]}`,
    line: c.line,
    price: c.price,
    bookTitle: c.bookTitle,
    isEstimated: c.isEstimated,
    sznAvg: c.sznAvg,
    l5Hits: c.l5Hits,
    l5N: c.l5N,
    l10Hits: c.l10Hits,
    l10N: c.l10N,
    sznHits: c.sznHits,
    sznN: c.sznN,
    l10Chrono: c.l10Chrono,
    mpgL10: p.mpgL10,
    mpgSzn: p.mpgSzn,
    minDelta: Math.round((p.mpgL10 - p.mpgSzn) * 10) / 10,
  };
}

function buildHeroKpis(
  hero: ScoredCandidate,
  defTeam: XRayTeamInfo,
  dvpRanks: Record<DvpStatKey, TeamDefenseRank> | null,
): { kpis: XRayHeroKpis; heroKey: DvpStatKey | null } {
  const hp = hero.player;
  const sznPct = hero.sznN > 0 ? Math.round((100 * hero.sznHits) / hero.sznN) : 0;
  const delta = hp.mpgL10 - hp.mpgSzn;

  let minMain = `${hp.mpgL10.toFixed(1)}m`;
  let minTone: "green" | "amber" = "green";
  let minSub2 = "Minutes steady";
  if (delta <= -2.5) {
    minMain = `${hp.mpgL10.toFixed(1)}m ↓`;
    minTone = "amber";
    minSub2 = "Watch role";
  } else if (delta >= 2.5) {
    minMain = `${hp.mpgL10.toFixed(1)}m ↑`;
    minTone = "green";
    minSub2 = "Minutes rising";
  }

  if (!dvpRanks) {
    return {
      heroKey: null,
      kpis: {
        formMain: `${hero.l5Hits} of ${hero.l5N}`,
        formSub: `${hero.sznHits}/${hero.sznN} SZN (${sznPct}%)`,
        minMain,
        minTone,
        minSub1: `L10 min vs ${hp.mpgSzn.toFixed(1)} SZN`,
        minSub2,
        edgeMain: "Matchup",
        edgeTone: "neutral",
        edgeSub1: `vs ${defTeam.shortName}`,
        edgeSub2: "DvP unavailable",
      },
    };
  }

  const relevantMap: Record<XRayMarketKey, DvpStatKey[]> = {
    points: ["fg", "pts"],
    threes: ["fg3m", "fg"],
    rebounds: ["reb"],
    assists: ["ast"],
    pr: ["fg", "pts", "reb"],
    pa: ["fg", "pts", "ast"],
    pra: ["fg", "pts", "reb", "ast"],
  };
  const relevant = relevantMap[hero.market];
  const favor = (k: DvpStatKey) => (k === "to" ? dvpRanks[k].rkLow : dvpRanks[k].rkHigh);
  let heroKey = relevant[0];
  let bestScore = Infinity;
  for (let i = 0; i < relevant.length; i++) {
    const k = relevant[i];
    const s = favor(k) + (i === 0 ? 0 : k === "fg" ? -1 : 0);
    if (s < bestScore) {
      bestScore = s;
      heroKey = k;
    }
  }
  const hr = dvpRanks[heroKey];
  const edgeMain = hr.rkHigh <= 15 ? `#${hr.rkHigh} Highest` : `#${hr.rkLow} Lowest`;
  const edgeTone: "green" | "red" | "neutral" =
    hr.rkHigh <= 10 ? "green" : hr.rkLow <= 10 ? "red" : "neutral";
  const edgeSub1Map: Record<DvpStatKey, string> = {
    fg: `${hr.val.toFixed(1)}% opp FG%`,
    pts: `${hr.val.toFixed(1)} points / g`,
    fg3m: `${hr.val.toFixed(1)} threes / g`,
    reb: `${hr.val.toFixed(1)} rebounds / g`,
    ast: `${hr.val.toFixed(1)} assists / g`,
    to: `${hr.val.toFixed(1)} TO / g`,
  };

  return {
    heroKey,
    kpis: {
      formMain: `${hero.l5Hits} of ${hero.l5N}`,
      formSub: `${hero.sznHits}/${hero.sznN} SZN (${sznPct}%)`,
      minMain,
      minTone,
      minSub1: `L10 min vs ${hp.mpgSzn.toFixed(1)} SZN`,
      minSub2,
      edgeMain,
      edgeTone,
      edgeSub1: edgeSub1Map[heroKey],
      edgeSub2: `allowed by ${defTeam.shortName}`,
    },
  };
}

function buildMatchupEdges(
  players: EnrichedPlayer[],
  selectedIds: Set<string>,
  offTeam: XRayTeamInfo,
  dvpRanks: Record<DvpStatKey, TeamDefenseRank> | null,
  byPos: Partial<Record<"PG" | "SG" | "SF" | "PF" | "C", PositionDvp>> | null,
  heroKey: DvpStatKey | null,
): XRayEdge[] {
  if (!dvpRanks || !byPos) return [];
  const rotation = players
    .filter((p) => p.games.length >= 5 && p.mpgL10 >= 15)
    .sort((a, b) => b.mpgL10 - a.mpgL10);

  const statLabels: [keyof Pick<PositionDvp, "pts" | "reb" | "ast" | "fg3m">, string][] = [
    ["pts", "Points"],
    ["reb", "Rebounds"],
    ["ast", "Assists"],
    ["fg3m", "Threes"],
  ];
  const prKey = {
    pts: "ptsPr",
    reb: "rebPr",
    ast: "astPr",
    fg3m: "fg3mPr",
  } as const;
  const prodVal = (p: EnrichedPlayer, k: "pts" | "reb" | "ast" | "fg3m") =>
    k === "pts" ? p.ppg : k === "reb" ? p.rpg : k === "ast" ? p.apg : p.tpmPg;
  const prodFloor = { pts: 8.0, reb: 3.0, ast: 2.0, fg3m: 0.3 } as const;

  type CandidateEdge = XRayEdge & { strength: number };
  const edges: CandidateEdge[] = [];

  for (const pos of ["PG", "SG", "SF", "PF", "C"] as const) {
    const r = byPos[pos];
    if (!r) continue;
    const primary = rotation.filter((p) => playerPositions(p.pos, p.ppg, p.rpg, p.apg)[0] === pos);
    const people =
      primary.length > 0
        ? primary
        : rotation.filter((p) => playerPositions(p.pos, p.ppg, p.rpg, p.apg).includes(pos));
    if (people.length === 0) continue;

    for (const [k, label] of statLabels) {
      const rk = r[prKey[k]];
      let kind: "soft" | "trap";
      let strength: number;
      if (rk >= 21) {
        kind = "soft";
        strength = rk - 15.5;
      } else if (rk <= 10) {
        kind = "trap";
        strength = 15.5 - rk;
      } else {
        continue;
      }
      const qualified = people.filter((p) => prodVal(p, k) >= prodFloor[k]);
      if (qualified.length === 0) continue;
      const ordered = [...people].sort((a, b) => {
        const qa = prodVal(a, k) >= prodFloor[k] ? 1 : 0;
        const qb = prodVal(b, k) >= prodFloor[k] ? 1 : 0;
        if (qb !== qa) return qb - qa;
        return b.mpgL10 - a.mpgL10;
      });
      let bonus = ordered.some((p) => selectedIds.has(p.id)) ? 1.5 : 0;
      if (k === "pts") bonus += 1.0;
      const who = ordered
        .slice(0, 2)
        .map((p) => lastName(p.name))
        .join(" / ");
      edges.push({
        kind,
        pos,
        stat: k,
        title: `${pos} ${label}`,
        rank: rk,
        val: r[k],
        unit: "/g",
        verb: "allowed",
        who,
        strength: strength + bonus,
      });
    }
  }

  for (const [k, label] of statLabels) {
    if (k === heroKey) continue;
    const r = dvpRanks[k];
    if (r.rkHigh <= 10) {
      edges.push({
        kind: "soft",
        pos: "ALL",
        stat: k,
        title: label,
        rank: 31 - r.rkHigh,
        val: r.val,
        unit: "/g",
        verb: "allowed",
        who: `All ${offTeam.shortName}`,
        strength: 15.5 - r.rkHigh - 1,
      });
    } else if (r.rkLow <= 10) {
      edges.push({
        kind: "trap",
        pos: "ALL",
        stat: k,
        title: label,
        rank: r.rkLow,
        val: r.val,
        unit: "/g",
        verb: "allowed",
        who: `All ${offTeam.shortName}`,
        strength: 15.5 - r.rkLow - 1,
      });
    }
  }

  edges.sort((a, b) => b.strength - a.strength);
  const chosen: CandidateEdge[] = [];
  const compatible = (e: CandidateEdge) =>
    chosen.every((x) => e.pos !== x.pos || e.pos === "ALL") &&
    !chosen.some((x) => e.stat === x.stat && e.kind === x.kind);

  const soft = edges.filter((e) => e.kind === "soft");
  const traps = edges.filter((e) => e.kind === "trap");
  for (const [group, limit] of [
    [soft, 2],
    [traps, 1],
  ] as const) {
    let count = 0;
    for (const e of group) {
      if (count >= limit) break;
      if (compatible(e)) {
        chosen.push(e);
        count++;
      }
    }
  }
  for (const e of edges) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(e) && compatible(e)) chosen.push(e);
  }
  for (const e of edges) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(e)) chosen.push(e);
  }

  if (chosen.length < 3) {
    const fallback: CandidateEdge[] = [];
    for (const [k, label, unit, verb] of [
      ["fg", "Opponent FG%", "%", "allowed"],
      ["to", "Turnovers forced", "/g", "forced"],
    ] as const) {
      if (k === heroKey) continue;
      const r = dvpRanks[k];
      const f = k === "to" ? r.rkLow : r.rkHigh;
      const kind: "soft" | "trap" = f <= 15 ? "soft" : "trap";
      const rk = kind === "soft" ? 31 - f : f;
      fallback.push({
        kind,
        pos: "ALL",
        stat: k,
        title: label,
        rank: rk,
        val: r.val,
        unit,
        verb,
        who: `All ${offTeam.shortName}`,
        strength: Math.abs(15.5 - f),
      });
    }
    fallback.sort((a, b) => b.strength - a.strength);
    for (const e of fallback) {
      if (chosen.length >= 3) break;
      if (!chosen.some((x) => x.pos === e.pos && x.stat === e.stat)) chosen.push(e);
    }
  }

  chosen.sort((a, b) => (a.kind === "soft" ? 0 : 1) - (b.kind === "soft" ? 0 : 1));
  return chosen.map(({ strength: _s, ...rest }) => rest);
}

function buildInjuryTeams(
  offTeam: XRayTeamInfo,
  defTeam: XRayTeamInfo,
  injuriesByTeam: Record<string, InjuryItem[]>,
): XRayInjuryTeam[] {
  const result: XRayInjuryTeam[] = [];
  for (const team of [offTeam, defTeam]) {
    const entry = Object.entries(injuriesByTeam).find(([key]) => normTeamName(key) === normTeamName(team.name) || sameTeam(key, team.abbr));
    const raw = entry?.[1] ?? [];
    const items: XRayInjuryChip[] = [];
    for (const it of raw) {
      const badge = normalizeInjuryBadge(it.status);
      if (!badge) continue;
      items.push({
        badge,
        name: it.name,
        tag: shortInjuryTag(it.detail),
      });
    }
    items.sort((a, b) => (a.badge === "OUT" || a.badge === "SUSP" ? 0 : 1) - (b.badge === "OUT" || b.badge === "SUSP" ? 0 : 1));
    const shown = items.slice(0, 6);
    result.push({
      team,
      healthy: items.length === 0,
      chips: shown,
      moreCount: Math.max(0, items.length - shown.length),
    });
  }
  return result;
}

export async function loadMatchupXRay(params: {
  date: string;
  away?: string;
  home?: string;
  gameId?: string;
  side?: "away" | "home";
}): Promise<XRayApiResponse> {
  const date = params.date;
  const side: "away" | "home" = params.side === "home" ? "home" : "away";
  const scoreboard = await loadScoreboard(date);
  const games = scoreboard.value.games;
  const seasonEndYear = scoreboard.value.seasonEndYear;

  if (games.length === 0) {
    return { date, games: [], card: null, error: "No NBA games on this date." };
  }

  let game: SlateGame | undefined;
  if (params.gameId) {
    game = games.find((g) => g.id === params.gameId);
  }
  if (!game && params.away && params.home) {
    game = games.find(
      (g) => sameTeam(g.away.abbr, params.away) && sameTeam(g.home.abbr, params.home),
    );
  }
  if (!game) game = games[0];

  const cacheKey = `xray:v1:${date}:${game.id}:${side}`;
  const computed = await cached(cacheKey, 5 * 60 * 1000, async (): Promise<{ card: XRayCardData | null; error: string | null }> => {
    const awayTeam = makeTeamInfo(game!.away.abbr, game!.away.name);
    const homeTeam = makeTeamInfo(game!.home.abbr, game!.home.name);
    const offTeam = side === "away" ? awayTeam : homeTeam;
    const defTeam = side === "away" ? homeTeam : awayTeam;

    const [rosterRes, injuriesRes, linesRes] = await Promise.all([
      loadRoster(offTeam.abbr),
      loadInjuries(),
      buildLines(date),
    ]);

    const offInjEntry = Object.entries(injuriesRes.value).find(([key]) => normTeamName(key) === normTeamName(offTeam.name) || sameTeam(key, offTeam.abbr));
    const offInjuries = offInjEntry?.[1] ?? [];
    const outNames = new Set(
      offInjuries
        .filter((it) => {
          const b = normalizeInjuryBadge(it.status);
          return b === "OUT" || b === "SUSP";
        })
        .map((it) => normName(it.name)),
    );

    const activeRoster = rosterRes.value.filter((p) => !outNames.has(normName(p.name)));

    // Prefer players who have posted lines; if no posted lines are available for this team, load top 12 roster players.
    const withPostedLines = activeRoster.filter((p) => {
      const m = linesRes.lines[p.id];
      return m && XRAY_MARKETS.some((k) => Boolean(m[k]));
    });
    const usingLiveLines = withPostedLines.length >= 3;
    const targetRoster = usingLiveLines ? withPostedLines : activeRoster.slice(0, 14);

    const enriched = await mapPool(targetRoster, 8, async (p): Promise<EnrichedPlayer | null> => {
      try {
        const { games: allGames } = await loadPlayerGames(p.id, seasonEndYear);
        const reg = allGames.filter((g) => g.seasonType === "regular" && g.played);
        if (reg.length < 5) return null;
        const n = reg.length;
        const avg = (fn: (g: ClientGame) => number | null) => {
          const vals = reg.map(fn).filter((v): v is number => v != null);
          return vals.length > 0 ? Math.round((vals.reduce((s, v) => s + v, 0) / vals.length) * 10) / 10 : 0;
        };
        const l5 = reg.slice(0, 5);
        const l10 = reg.slice(0, Math.min(10, n));
        const mpg = (arr: ClientGame[]) => {
          const mins = arr.map((g) => g.min).filter((v): v is number => v != null);
          return mins.length > 0 ? Math.round((mins.reduce((s, v) => s + v, 0) / mins.length) * 10) / 10 : 0;
        };
        return {
          id: p.id,
          name: p.name,
          shortName: p.name,
          pos: p.pos ?? "",
          headshot: `https://a.espncdn.com/i/headshots/nba/players/full/${p.id}.png`,
          games: reg,
          ppg: avg((g) => g.pts),
          rpg: avg((g) => g.reb),
          apg: avg((g) => g.ast),
          tpmPg: avg((g) => g.fg3m),
          mpgL5: mpg(l5),
          mpgL10: mpg(l10),
          mpgSzn: mpg(reg),
        };
      } catch {
        return null;
      }
    });

    const players = enriched.filter((p): p is EnrichedPlayer => Boolean(p));
    if (players.length === 0) {
      return { card: null, error: `Not enough played regular-season game logs found for ${offTeam.name}.` };
    }

    const candidates: ScoredCandidate[] = [];
    for (const p of players) {
      const playerLines = linesRes.lines[p.id];
      for (const mkey of XRAY_MARKETS) {
        const posted: PostedLine | undefined = playerLines?.[mkey as MarketKey];
        if (usingLiveLines && !posted) continue;
        const valsAll = p.games
          .map((g) => metricValue(g, mkey))
          .filter((v): v is number => v != null);
        if (valsAll.length < 5) continue;

        const sznAvg = Math.round((valsAll.reduce((s, v) => s + v, 0) / valsAll.length) * 10) / 10;
        const l10Vals = valsAll.slice(0, Math.min(10, valsAll.length));
        const l10Avg = l10Vals.reduce((s, v) => s + v, 0) / l10Vals.length;
        const line = posted ? posted.line : defaultLine(mkey as MarketKey, l10Avg);
        if (line == null || line <= 0) continue;

        const price = posted?.overPrice ?? null;
        const isEstimated = !posted;
        const bookTitle = posted ? posted.bookTitle : "Est.";

        const l5Vals = valsAll.slice(0, 5);
        const l5Hits = l5Vals.filter((v) => v > line).length;
        const l10Hits = l10Vals.filter((v) => v > line).length;
        const sznHits = valsAll.filter((v) => v > line).length;

        const l10Rate = l10Hits / l10Vals.length;
        const l5Rate = l5Hits / l5Vals.length;
        const sznRate = sznHits / valsAll.length;

        const priceBonus =
          price == null ? 0 : price >= -125 && price <= 130 ? 0.08 : price < -140 ? -0.25 : 0;
        const coreBonus =
          mkey === "threes" || mkey === "points" || mkey === "rebounds" || mkey === "pr" ? 0.04 : 0;
        const minBonus = p.mpgL5 >= 24 ? 0.03 : -0.05;
        const score = l10Rate * 0.45 + l5Rate * 0.3 + sznRate * 0.25 + priceBonus + coreBonus + minBonus;

        candidates.push({
          player: p,
          market: mkey,
          line,
          price,
          bookTitle,
          isEstimated,
          sznAvg,
          l5Hits,
          l5N: l5Vals.length,
          l10Hits,
          l10N: l10Vals.length,
          sznHits,
          sznN: valsAll.length,
          l10Chrono: [...l10Vals].reverse(),
          score,
        });
      }
    }

    if (candidates.length === 0) {
      return { card: null, error: `No prop candidates available for ${offTeam.name}.` };
    }

    const fairCands = candidates.filter((c) => c.price == null || c.price >= -135);
    const pool = (fairCands.length >= 6 ? fairCands : candidates).sort(
      (a, b) =>
        b.score - a.score ||
        b.l10Hits - a.l10Hits ||
        b.l5Hits - a.l5Hits ||
        (b.price ?? -110) - (a.price ?? -110),
    );

    const topSix: ScoredCandidate[] = [];
    const perPlayer = new Map<string, number>();
    for (const c of pool) {
      const cnt = perPlayer.get(c.player.id) ?? 0;
      if (cnt >= 2) continue;
      topSix.push(c);
      perPlayer.set(c.player.id, cnt + 1);
      if (topSix.length === 6) break;
    }
    topSix.sort((a, b) => b.l10Hits - a.l10Hits || b.l5Hits - a.l5Hits || b.score - a.score);

    const hero = topSix[0];
    const distinct: ScoredCandidate[] = [hero];
    const seen = new Set<string>([hero.player.id]);
    for (const c of pool) {
      if (distinct.length === 5) break;
      if (!seen.has(c.player.id)) {
        distinct.push(c);
        seen.add(c.player.id);
      }
    }
    if (distinct.length < 5) {
      for (const c of pool) {
        if (distinct.length === 5) break;
        if (!distinct.includes(c)) distinct.push(c);
      }
    }
    const selected = [
      hero,
      ...distinct.slice(1).sort((a, b) => b.score - a.score || b.l10Hits - a.l10Hits || b.l5Hits - a.l5Hits),
    ];

    const dvp = loadTeamDvp(defTeam.abbr);
    const { kpis: heroKpis, heroKey } = buildHeroKpis(hero, defTeam, dvp?.ranks ?? null);
    const selectedIds = new Set(selected.map((c) => c.player.id));
    const edges = buildMatchupEdges(players, selectedIds, offTeam, dvp?.ranks ?? null, dvp?.byPos ?? null, heroKey);
    const injuryTeams = buildInjuryTeams(offTeam, defTeam, injuriesRes.value);

    const heroRow = toPropRow(hero);
    const propRows = selected.map(toPropRow);
    const heroLast = lastName(hero.player.name);
    const headlineLines = splitHeadline(`${heroLast} over ${hero.line} ${PROP_DISPLAY[hero.market]}`);

    // Bottom line summary
    const second = selected.slice(1).find((c) => c.player.id !== hero.player.id) ?? selected[1] ?? null;
    const leadText = `${heroLast} ${heroRow.propLabel}${hero.price != null ? ` (${formatAmericanOdds(hero.price)})` : ""}`;
    const backupText = second
      ? `${lastName(second.player.name)} ${toPropRow(second).propLabel}${second.price != null ? ` (${formatAmericanOdds(second.price)})` : ""}`
      : null;

    let caveat = "recheck the Fanatics price before tip-off";
    const hDelta = hero.player.mpgL10 - hero.player.mpgSzn;
    const heroInj = offInjuries.find((it) => normName(it.name) === normName(hero.player.name));
    const heroPos = playerPositions(hero.player.pos, hero.player.ppg, hero.player.rpg, hero.player.apg)[0];
    const heroTrap = edges.find((e) => e.kind === "trap" && (e.pos === heroPos || e.pos === "ALL"));

    if (hDelta <= -2.5) {
      caveat = `keep an eye on ${heroLast}'s recent minutes dip`;
    } else if (heroInj) {
      caveat = `confirm ${heroLast} is active before betting`;
    } else if (heroTrap) {
      caveat = `watch for tough defense against ${heroTrap.title}`;
    } else if (hero.price != null && hero.price < -125) {
      caveat = "avoid paying a worse price than the one shown";
    } else if (second && second.player.mpgL10 - second.player.mpgSzn <= -2.5) {
      caveat = `keep an eye on ${lastName(second.player.name)}'s recent minutes dip`;
    } else if (dvp && dvp.ranks.to.rkHigh <= 5) {
      caveat = `watch for turnovers against the ${defTeam.shortName}`;
    }

    const card: XRayCardData = {
      date,
      side,
      gameId: game!.id,
      tip: game!.tip,
      tipLabel: formatEtTipLabel(game!.tip),
      awayTeam,
      homeTeam,
      offTeam,
      defTeam,
      headlineLines,
      hero: heroRow,
      heroKpis,
      props: propRows,
      edges,
      fullDvp: dvp?.positions ?? [],
      injuries: injuryTeams,
      bottomLine: {
        lead: leadText,
        backup: backupText,
        caveat,
      },
      linesSource: {
        live: usingLiveLines,
        providerLabel: linesRes.providerLabel,
        fanaticsSeen: linesRes.fanaticsSeen,
        note: usingLiveLines
          ? null
          : linesRes.configured
            ? "No live sportsbook lines posted for this side yet. Showing estimated benchmarks."
            : "Live sportsbook key not configured. Showing estimated benchmarks.",
      },
      updatedAt: new Date().toISOString(),
    };

    return { card, error: null };
  });

  return {
    date,
    games,
    card: computed.value.card,
    error: computed.value.error,
  };
}
