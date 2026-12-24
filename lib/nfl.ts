import { cached, mapPool } from "./cache";
import { getJson } from "./http";
import { normName, normOddsPlayerName, toEtDate } from "./names";

/**
 * NFL player-prop board.
 * Schedule, rosters, injuries, player game logs, and opponent splits: ESPN public JSON.
 * Posted lines: PropLine bulk NFL odds (Fanatics first), main over/under lines only.
 * Overs only. Nothing is filled in with a sample number.
 */

const MINUTE = 60 * 1000;
const ESPN = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const ESPN_WEB = "https://site.web.api.espn.com/apis/common/v3/sports/football/nfl";

export const NFL_MARKETS = [
  "pass_yds",
  "pass_tds",
  "pass_cmp",
  "pass_att",
  "rush_yds",
  "rush_att",
  "rec_yds",
  "receptions",
  "rush_rec_yds",
  "anytime_td",
] as const;

export type NflMarket = (typeof NFL_MARKETS)[number];

export const NFL_MARKET_LABEL: Record<NflMarket, string> = {
  pass_yds: "Passing yards",
  pass_tds: "Passing TDs",
  pass_cmp: "Completions",
  pass_att: "Pass attempts",
  rush_yds: "Rushing yards",
  rush_att: "Rush attempts",
  rec_yds: "Receiving yards",
  receptions: "Receptions",
  rush_rec_yds: "Rush + rec yards",
  anytime_td: "Anytime TD",
};

const ODDS_TO_NFL: Record<string, NflMarket> = {
  player_pass_yds: "pass_yds",
  player_pass_tds: "pass_tds",
  player_pass_completions: "pass_cmp",
  player_pass_attempts: "pass_att",
  player_rush_yds: "rush_yds",
  player_rush_attempts: "rush_att",
  player_reception_yds: "rec_yds",
  player_receptions: "receptions",
  player_rush_reception_yds: "rush_rec_yds",
  player_anytime_td: "anytime_td",
};

export function isNflMarket(value: string): value is NflMarket {
  return (NFL_MARKETS as readonly string[]).includes(value);
}

type Json = Record<string, unknown>;
const rec = (v: unknown): Json | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/,/g, "");
  if (t === "" || t === "-" || t === "--") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export type NflTeam = { id: string; abbr: string; name: string };
export type NflGame = {
  id: string;
  kickoff: string;
  etDate: string;
  status: string;
  state: string;
  week: number | null;
  home: NflTeam;
  away: NflTeam;
};

export function parseNflScoreboard(payload: unknown): { games: NflGame[]; week: number | null; season: number | null } {
  const root = rec(payload);
  const week = num(rec(root?.week)?.number);
  let season: number | null = null;
  const games: NflGame[] = [];
  for (const ev of arr(root?.events)) {
    const e = rec(ev);
    const comp = rec(arr(e?.competitions)[0]);
    if (!e || !comp) continue;
    season ??= num(rec(e.season)?.year);
    let home: NflTeam | null = null;
    let away: NflTeam | null = null;
    for (const c of arr(comp.competitors)) {
      const row = rec(c);
      const team = rec(row?.team);
      if (!row || !team) continue;
      const t = { id: str(team.id), abbr: str(team.abbreviation), name: str(team.displayName) };
      if (row.homeAway === "home") home = t;
      if (row.homeAway === "away") away = t;
    }
    const date = str(e.date);
    if (!home || !away || !date) continue;
    const status = rec(rec(comp.status)?.type);
    games.push({
      id: str(e.id),
      kickoff: date,
      etDate: toEtDate(date),
      status: str(status?.shortDetail) || str(status?.detail),
      state: str(status?.state) || "pre",
      week: num(rec(e.week)?.number) ?? week,
      home,
      away,
    });
  }
  games.sort((a, b) => a.kickoff.localeCompare(b.kickoff));
  return { games, week, season };
}

export async function loadNflScoreboard(date: string) {
  const stamp = date.replaceAll("-", "");
  return cached(`nfl:scoreboard:${stamp}`, 2 * MINUTE, async () => {
    const { json } = await getJson<unknown>(`${ESPN}/scoreboard?dates=${stamp}`);
    return parseNflScoreboard(json);
  });
}

export type NflRosterPlayer = {
  id: string;
  name: string;
  pos: string | null;
  group: string;
  injury: string | null;
};

export function parseNflRoster(payload: unknown): NflRosterPlayer[] {
  const root = rec(payload);
  const out: NflRosterPlayer[] = [];
  for (const g of arr(root?.athletes)) {
    const group = rec(g);
    if (!group) continue;
    for (const it of arr(group.items)) {
      const p = rec(it);
      if (!p || !p.id) continue;
      const injuries = arr(p.injuries).map(rec).filter((x): x is Json => x != null);
      out.push({
        id: str(p.id),
        name: str(p.displayName) || str(p.fullName),
        pos: str(rec(p.position)?.abbreviation) || null,
        group: str(group.position),
        injury: injuries.length ? str(injuries[0].status) || null : null,
      });
    }
  }
  return out;
}

async function loadNflRoster(team: NflTeam) {
  return cached(`nfl:roster:${team.id}`, 60 * MINUTE, async () => {
    const { json } = await getJson<unknown>(`${ESPN}/teams/${encodeURIComponent(team.id)}/roster`);
    return parseNflRoster(json);
  });
}

export type NflInjury = { id: string | null; name: string; status: string; detail: string };

/** Latest status per player from the ESPN NFL injury feed, keyed by team display name. */
export function parseNflInjuries(payload: unknown): Record<string, NflInjury[]> {
  const root = rec(payload);
  const out: Record<string, NflInjury[]> = {};
  for (const t of arr(root?.injuries)) {
    const team = rec(t);
    if (!team) continue;
    const name = str(team.displayName);
    const latest = new Map<string, NflInjury & { date: string }>();
    for (const i of arr(team.injuries)) {
      const row = rec(i);
      const athlete = rec(row?.athlete);
      if (!row || !athlete) continue;
      const href = arr(athlete.links).map((l) => str(rec(l)?.href)).find((h) => /\/id\/\d+\//.test(h)) ?? "";
      const id = href.match(/\/id\/(\d+)\//)?.[1] ?? null;
      const player = str(athlete.displayName);
      const key = id ?? normName(player);
      const date = str(row.date);
      const prev = latest.get(key);
      if (prev && prev.date > date) continue;
      latest.set(key, {
        id,
        name: player,
        status: str(row.status),
        detail: str(rec(row.details)?.type) || str(row.shortComment).slice(0, 160),
        date,
      });
    }
    out[name] = [...latest.values()].map(({ date: _date, ...rest }) => rest);
  }
  return out;
}

async function loadNflInjuries() {
  return cached("nfl:injuries", 10 * MINUTE, async () => {
    const { json } = await getJson<unknown>(`${ESPN}/injuries`, 30000);
    return parseNflInjuries(json);
  });
}

export type NflLogGame = {
  id: string;
  date: string;
  etDate: string;
  week: number | null;
  oppAbbr: string;
  teamAbbr: string;
  home: boolean | null;
  season: number;
  seasonType: "regular" | "postseason" | "other";
  result: string | null;
  stats: Record<NflMarket, number | null>;
};

function statOf(names: string[], stats: string[], key: string): number | null {
  const i = names.indexOf(key);
  if (i < 0) return 0; // ESPN leaves out stat groups a player never records (for example, a WR with no passes).
  return num(stats[i]);
}

function addNullable(a: number | null, b: number | null): number | null {
  if (a == null && b == null) return null;
  return (a ?? 0) + (b ?? 0);
}

export function parseNflGameLog(payload: unknown, season: number): NflLogGame[] {
  const root = rec(payload);
  if (!root) return [];
  const names = arr(root.names).map(str);
  const events = rec(root.events) ?? {};
  const out: NflLogGame[] = [];
  const seen = new Set<string>();
  for (const st of arr(root.seasonTypes)) {
    const block = rec(st);
    if (!block) continue;
    const label = str(block.displayName).toLowerCase();
    if (label.includes("preseason")) continue;
    const seasonType = label.includes("postseason") || label.includes("playoff") ? "postseason" : label.includes("regular") ? "regular" : "other";
    for (const c of arr(block.categories)) {
      for (const ev of arr(rec(c)?.events)) {
        const row = rec(ev);
        const id = str(row?.eventId);
        if (!row || !id || seen.has(id)) continue;
        seen.add(id);
        const stats = arr(row.stats).map(str);
        const meta = rec(events[id]) ?? {};
        const date = str(meta.gameDate);
        const passYds = statOf(names, stats, "passingYards");
        const rushYds = statOf(names, stats, "rushingYards");
        const recYds = statOf(names, stats, "receivingYards");
        const rushTd = statOf(names, stats, "rushingTouchdowns");
        const recTd = statOf(names, stats, "receivingTouchdowns");
        const td = addNullable(rushTd, recTd);
        out.push({
          id,
          date,
          etDate: date ? toEtDate(date) : "",
          week: num(meta.week),
          oppAbbr: str(rec(meta.opponent)?.abbreviation),
          teamAbbr: str(rec(meta.team)?.abbreviation),
          home: meta.atVs === "vs" ? true : meta.atVs === "@" ? false : null,
          season,
          seasonType,
          result: str(meta.gameResult) ? `${str(meta.gameResult)} ${str(meta.score)}`.trim() : null,
          stats: {
            pass_yds: passYds,
            pass_tds: statOf(names, stats, "passingTouchdowns"),
            pass_cmp: statOf(names, stats, "completions"),
            pass_att: statOf(names, stats, "passingAttempts"),
            rush_yds: rushYds,
            rush_att: statOf(names, stats, "rushingAttempts"),
            rec_yds: recYds,
            receptions: statOf(names, stats, "receptions"),
            rush_rec_yds: addNullable(rushYds, recYds),
            anytime_td: td == null ? null : td > 0 ? 1 : 0,
          },
        });
      }
    }
  }
  out.sort((a, b) => b.date.localeCompare(a.date));
  return out;
}

async function loadNflGameLog(id: string, season: number, current: boolean) {
  return cached(`nfl:log:${id}:${season}`, current ? 20 * MINUTE : 12 * 60 * MINUTE, async () => {
    try {
      const { json } = await getJson<unknown>(`${ESPN_WEB}/athletes/${encodeURIComponent(id)}/gamelog?season=${season}`);
      return parseNflGameLog(json, season);
    } catch (error) {
      if (error && typeof error === "object" && (error as { status?: number }).status === 404) return [] as NflLogGame[];
      throw error;
    }
  });
}

export type NflDefenseKey = "passYds" | "passTds" | "completions" | "passAtt" | "rushYds" | "rushAtt" | "recYds" | "receptions" | "rushRecYds" | "oppTds";

export const NFL_DEFENSE_FOR_MARKET: Record<NflMarket, { key: NflDefenseKey; label: string }> = {
  pass_yds: { key: "passYds", label: "Passing yards allowed per game" },
  pass_tds: { key: "passTds", label: "Passing TDs allowed per game" },
  pass_cmp: { key: "completions", label: "Completions allowed per game" },
  pass_att: { key: "passAtt", label: "Pass attempts faced per game" },
  rush_yds: { key: "rushYds", label: "Rushing yards allowed per game" },
  rush_att: { key: "rushAtt", label: "Rush attempts faced per game" },
  rec_yds: { key: "recYds", label: "Receiving yards allowed per game" },
  receptions: { key: "receptions", label: "Receptions allowed per game" },
  rush_rec_yds: { key: "rushRecYds", label: "Rushing + receiving yards allowed per game" },
  anytime_td: { key: "oppTds", label: "Offensive TDs allowed per game" },
};

export type NflTeamDefense = {
  abbr: string;
  name: string;
  gp: number | null;
  stats: Record<NflDefenseKey, number | null>;
  ranks: Record<NflDefenseKey, number | null>;
  teamsRanked: number;
};

export function parseNflDefense(payload: unknown): Record<string, NflTeamDefense> {
  const root = rec(payload);
  const cats = arr(root?.categories).map(rec);
  const namesOf = (name: string) => arr(cats.find((c) => c?.name === name)?.names).map(str);
  const passing = namesOf("passing");
  const rushing = namesOf("rushing");
  const receiving = namesOf("receiving");
  const teams: NflTeamDefense[] = [];
  for (const t of arr(root?.teams)) {
    const row = rec(t);
    const team = rec(row?.team);
    if (!row || !team) continue;
    const split = (name: string) => arr(rec(arr(row.categories).find((c) => rec(c)?.name === name && str(rec(c)?.splitId) === "900"))?.values);
    const gpSplit = arr(rec(arr(row.categories).find((c) => rec(c)?.name === "general" && str(rec(c)?.splitId) === "0"))?.values);
    const gp = num(gpSplit[0]);
    const pick = (values: unknown[], names: string[], key: string, occurrence = 0) => {
      let seen = 0;
      for (let i = 0; i < names.length; i += 1) {
        if (names[i] !== key) continue;
        if (seen === occurrence) return num(values[i]);
        seen += 1;
      }
      return null;
    };
    const perGame = (total: number | null) => (total == null || !gp ? null : total / gp);
    const p = split("passing");
    const r = split("rushing");
    const rc = split("receiving");
    const passYds = perGame(pick(p, passing, "passingYards"));
    const rushYds = perGame(pick(r, rushing, "rushingYards", 0));
    const recYds = perGame(pick(rc, receiving, "receivingYards"));
    teams.push({
      abbr: str(team.abbreviation),
      name: str(team.displayName),
      gp,
      stats: {
        passYds,
        passTds: perGame(pick(p, passing, "passingTouchdowns")),
        completions: perGame(pick(p, passing, "completions")),
        passAtt: perGame(pick(p, passing, "passingAttempts")),
        rushYds,
        rushAtt: perGame(pick(r, rushing, "rushingAttempts")),
        recYds,
        receptions: perGame(pick(rc, receiving, "receptions")),
        rushRecYds: rushYds == null && recYds == null ? null : (rushYds ?? 0) + (recYds ?? 0),
        oppTds: addNullable(perGame(pick(r, rushing, "rushingTouchdowns")), perGame(pick(rc, receiving, "receivingTouchdowns"))),
      },
      ranks: {} as Record<NflDefenseKey, number | null>,
      teamsRanked: 0,
    });
  }
  const keys: NflDefenseKey[] = ["passYds", "passTds", "completions", "passAtt", "rushYds", "rushAtt", "recYds", "receptions", "rushRecYds", "oppTds"];
  for (const key of keys) {
    const values = teams.map((t) => t.stats[key]).filter((v): v is number => v != null).sort((a, b) => a - b);
    for (const t of teams) {
      const v = t.stats[key];
      t.ranks[key] = v == null ? null : values.findIndex((x) => Math.abs(x - v) < 1e-9) + 1;
      t.teamsRanked = Math.max(t.teamsRanked, values.length);
    }
  }
  return Object.fromEntries(teams.map((t) => [t.abbr, t]));
}

async function loadNflDefense(season: number) {
  return cached(`nfl:defense:${season}`, 60 * MINUTE, async () => {
    const { json } = await getJson<unknown>(
      `${ESPN_WEB}/statistics/byteam?region=us&lang=en&contentorigin=espn&limit=40&season=${season}&seasontype=2`,
    );
    return parseNflDefense(json);
  });
}

// ---------- PropLine ----------

type Offer = {
  playerId: string | null;
  playerName: string;
  playerTeam: string | null;
  market: NflMarket;
  book: string;
  title: string;
  line: number;
  overPrice: number | null;
};

export type NflPostedLine = {
  line: number;
  book: string;
  label: string;
  overPrice: number | null;
  fallback: boolean;
};

const NFL_BOOKS = "fanatics,draftkings,fanduel,betmgm,betrivers,bovada,betonlineag,williamhill_us";
const NFL_ODDS_MARKETS = Object.keys(ODDS_TO_NFL).join(",");

async function loadNflPropLine(): Promise<unknown[]> {
  const key = process.env.PROPLINE_API_KEY?.trim() ?? "";
  const result = await cached("nfl:propline:odds", 15 * MINUTE, async () => {
    const url = new URL("https://api.prop-line.com/v1/sports/football_nfl/odds");
    url.searchParams.set("markets", NFL_ODDS_MARKETS);
    url.searchParams.set("bookmakers", NFL_BOOKS);
    const response = await fetch(url, {
      headers: { accept: "application/json", "accept-encoding": "gzip", "x-api-key": key },
      signal: AbortSignal.timeout(40000),
      cache: "no-store",
    });
    if (!response.ok) {
      const err = new Error(`PropLine NFL request failed (${response.status})`) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }
    const json: unknown = await response.json();
    if (Array.isArray(json)) return json;
    return arr(rec(json)?.data);
  });
  return result.value;
}

function pickMain(outcomes: Json[]): { line: number; over: number | null } | null {
  const groups = new Map<number, { over: number | null; under: number | null }>();
  for (const o of outcomes) {
    const point = num(o.point);
    if (point == null) continue;
    const side = str(o.name).toLowerCase();
    if (side !== "over" && side !== "under") continue;
    const g = groups.get(point) ?? { over: null, under: null };
    if (side === "over") g.over = num(o.price);
    else g.under = num(o.price);
    groups.set(point, g);
  }
  let best: { line: number; over: number | null; score: number } | null = null;
  for (const [line, g] of groups) {
    if (g.over == null && g.under == null) continue;
    const score = Math.abs((g.over ?? g.under ?? 0) - -110) + (g.over == null || g.under == null ? 50 : 0);
    if (!best || score < best.score - 1e-9 || (Math.abs(score - best.score) <= 1e-9 && line < best.line)) best = { line, over: g.over, score };
  }
  return best ? { line: best.line, over: best.over } : null;
}

export function parseNflOffers(events: unknown[], date: string): { offers: (Offer & { home: string; away: string })[]; games: number } {
  const offers: (Offer & { home: string; away: string })[] = [];
  let games = 0;
  for (const ev of events) {
    const e = rec(ev);
    if (!e) continue;
    const commence = str(e.commence_time);
    if (!commence || toEtDate(commence) !== date) continue;
    games += 1;
    const home = str(e.home_team);
    const away = str(e.away_team);
    for (const b of arr(e.bookmakers)) {
      const book = rec(b);
      if (!book?.key) continue;
      for (const m of arr(book.markets)) {
        const market = rec(m);
        if (!market) continue;
        const key = ODDS_TO_NFL[str(market.key)];
        if (!key) continue;
        if (market.line_type != null && market.line_type !== "main") continue;
        if (market.suspended_at) continue;
        const outcomes = arr(market.outcomes).map(rec).filter((x): x is Json => x != null);
        const base = { market: key, book: str(book.key), title: str(book.title) || str(book.key) };
        if (key === "anytime_td") {
          for (const o of outcomes) {
            const name = str(o.description) || str(o.name);
            if (!name) continue;
            offers.push({
              ...base,
              playerId: espnId(o.player_id),
              playerName: name,
              playerTeam: str(o.player_team) || null,
              line: 0.5,
              overPrice: num(o.price),
              home,
              away,
            });
          }
          continue;
        }
        const byPlayer = new Map<string, Json[]>();
        for (const o of outcomes) {
          const name = str(o.description);
          if (!name) continue;
          const list = byPlayer.get(name) ?? [];
          list.push(o);
          byPlayer.set(name, list);
        }
        for (const [name, list] of byPlayer) {
          const picked = pickMain(list);
          if (!picked) continue;
          const withId = list.find((o: Json) => espnId(o.player_id));
          offers.push({
            ...base,
            playerId: withId ? espnId(withId.player_id) : null,
            playerName: name,
            playerTeam: str(list.find((o: Json) => o.player_team)?.player_team) || null,
            line: picked.line,
            overPrice: picked.over,
            home,
            away,
          });
        }
      }
    }
  }
  return { offers, games };
}

function espnId(value: unknown): string | null {
  const m = str(value).match(/^(?:espn:)?(\d{1,12})$/);
  return m ? m[1] : null;
}

const BOOK_PRIORITY = ["fanatics", "draftkings", "fanduel", "betmgm", "betrivers", "bovada", "betonlineag", "williamhill_us"];

function chooseLine(list: Offer[]): NflPostedLine | null {
  if (list.length === 0) return null;
  const fan = list.find((o) => o.book === "fanatics");
  if (fan) return { line: fan.line, book: fan.book, label: fan.title || "Fanatics", overPrice: fan.overPrice, fallback: false };
  const sorted = [...list].sort((a, b) => BOOK_PRIORITY.indexOf(a.book) - BOOK_PRIORITY.indexOf(b.book));
  if (sorted.length === 1) {
    const only = sorted[0];
    return { line: only.line, book: only.book, label: `${only.title} (no Fanatics line)`, overPrice: only.overPrice, fallback: true };
  }
  const counts = new Map<number, number>();
  for (const o of sorted) counts.set(o.line, (counts.get(o.line) ?? 0) + 1);
  const mean = sorted.reduce((s, o) => s + o.line, 0) / sorted.length;
  let best = sorted[0].line;
  for (const [line, count] of counts) {
    const dBest = Math.abs(best - mean);
    const d = Math.abs(line - mean);
    if (d < dBest - 1e-9 || (Math.abs(d - dBest) <= 1e-9 && (count > (counts.get(best) ?? 0) || (count === (counts.get(best) ?? 0) && line < best)))) best = line;
  }
  const at = sorted.filter((o) => Math.abs(o.line - best) < 1e-9 && o.overPrice != null);
  const price = at.length ? Math.max(...at.map((o) => o.overPrice as number)) : null;
  return { line: best, book: "consensus", label: `Consensus of ${sorted.length} books (no Fanatics line)`, overPrice: price, fallback: true };
}

// ---------- Windows ----------

export type NflWindow = { hits: number; games: number; pushes: number; pct: number | null; average: number | null };

export function nflWindow(games: NflLogGame[], market: NflMarket, line: number | null, limit: number | null): NflWindow {
  const values: number[] = [];
  for (const g of games) {
    const v = g.stats[market];
    if (v == null) continue;
    values.push(v);
    if (limit != null && values.length >= limit) break;
  }
  if (values.length === 0) return { hits: 0, games: 0, pushes: 0, pct: null, average: null };
  const average = values.reduce((s, v) => s + v, 0) / values.length;
  if (line == null) return { hits: 0, games: 0, pushes: 0, pct: null, average };
  let hits = 0;
  let pushes = 0;
  for (const v of values) {
    if (Math.abs(v - line) < 1e-9) pushes += 1;
    else if (v > line) hits += 1;
  }
  return { hits, games: values.length, pushes, pct: (hits / values.length) * 100, average };
}

// ---------- Board ----------

export type NflBoardRow = {
  id: string;
  name: string;
  pos: string | null;
  teamAbbr: string;
  opponentAbbr: string;
  home: boolean;
  gameId: string;
  kickoff: string;
  injury: { status: string; detail: string } | null;
  lines: Partial<Record<NflMarket, NflPostedLine>>;
  rates: Partial<Record<NflMarket, { l5: NflWindow; l10: NflWindow; season: NflWindow; h2h: NflWindow; h2hLast: NflWindow }>>;
  log: { season: number; games: NflLogGame[] }[];
  logError: string | null;
};

export type NflBoardResponse = {
  sport: "nfl";
  date: string;
  season: number;
  week: number | null;
  locked?: boolean;
  games: NflGame[];
  rows: NflBoardRow[];
  defense: Record<string, NflTeamDefense>;
  defenseNote: string;
  lines: {
    configured: boolean;
    provider: string | null;
    error: string | null;
    updatedAt: string | null;
    fanaticsSeen: boolean;
    books: string[];
    unmatched: string[];
  };
  hiddenOut: number;
  sources: { scoreboard: string | null; injuries: string | null; defense: string | null };
  updatedAt: string;
};

const DEFENSE_NOTE = "Opponent ranks use ESPN team opponent splits, per game. Rank 1 allows the fewest, so a higher rank is a softer defense for overs. Ranks are team totals, not position splits.";

function isUnavailable(status: string | null | undefined): boolean {
  if (!status) return false;
  return /^(out|injured reserve|ir|suspension|suspended|physically unable)/i.test(status.trim());
}

/** Match teams by nickname so "LV Raiders" and "Las Vegas Raiders" are the same team. */
function teamKey(name: string): string {
  const parts = normName(name).split(" ").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "";
}

export async function buildNflBoard(date: string): Promise<NflBoardResponse> {
  const scoreboard = await loadNflScoreboard(date);
  const games = scoreboard.value.games.filter((g) => g.etDate === date);
  const season = scoreboard.value.season ?? Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) <= 2 ? 1 : 0);
  const [injuries, defense] = await Promise.all([loadNflInjuries().catch(() => null), loadNflDefense(season).catch(() => null)]);

  const linesMeta: NflBoardResponse["lines"] = {
    configured: (process.env.PROPLINE_API_KEY?.trim() ?? "") !== "",
    provider: (process.env.PROPLINE_API_KEY?.trim() ?? "") !== "" ? "PropLine" : null,
    error: null,
    updatedAt: null,
    fanaticsSeen: false,
    books: [],
    unmatched: [],
  };

  let offers: (Offer & { home: string; away: string })[] = [];
  if (linesMeta.configured && games.length > 0) {
    try {
      const events = await loadNflPropLine();
      offers = parseNflOffers(events, date).offers;
      linesMeta.updatedAt = new Date().toISOString();
    } catch (error) {
      const status = (error as { status?: number }).status;
      linesMeta.error =
        status === 429
          ? "PropLine quota is used up. No sportsbook lines are shown."
          : status === 401 || status === 403
            ? "PropLine rejected the key. No sportsbook lines are shown."
            : "Sportsbook lines from PropLine are unavailable right now.";
    }
  }

  const teamList = games.flatMap((g) => [g.home, g.away]);
  const rosters = await mapPool(teamList, 4, async (team) => {
    try {
      return { team, players: (await loadNflRoster(team)).value };
    } catch {
      return { team, players: [] as NflRosterPlayer[] };
    }
  });
  const rosterById = new Map<string, NflRosterPlayer & { team: NflTeam }>();
  for (const r of rosters) for (const p of r.players) rosterById.set(p.id, { ...p, team: r.team });

  type Bucket = { id: string | null; name: string; game: NflGame; team: NflTeam | null; byMarket: Map<NflMarket, Offer[]> };
  const buckets = new Map<string, Bucket>();
  const unmatched = new Set<string>();
  const books = new Set<string>();

  for (const offer of offers) {
    const game = games.find((g) => teamKey(g.home.name) === teamKey(offer.home) && teamKey(g.away.name) === teamKey(offer.away));
    if (!game) continue;
    let id = offer.playerId;
    let team: NflTeam | null = null;
    const rosterTeams = rosters.filter((r) => r.team.id === game.home.id || r.team.id === game.away.id);
    if (id && rosterById.has(id)) team = rosterById.get(id)!.team;
    if (!team && offer.playerTeam) {
      team = [game.home, game.away].find((t) => teamKey(t.name) === teamKey(offer.playerTeam!)) ?? null;
    }
    if (!id) {
      const target = normOddsPlayerName(offer.playerName);
      const hits = rosterTeams.flatMap((r) => r.players.filter((p) => normName(p.name) === target).map((p) => ({ p, team: r.team })));
      if (hits.length === 1) {
        id = hits[0].p.id;
        team = hits[0].team;
      }
    }
    if (!id || !team || (team.id !== game.home.id && team.id !== game.away.id)) {
      if (unmatched.size < 25) unmatched.add(offer.playerName);
      continue;
    }
    books.add(offer.title);
    if (offer.book === "fanatics") linesMeta.fanaticsSeen = true;
    const bucket = buckets.get(id) ?? { id, name: rosterById.get(id)?.name ?? offer.playerName, game, team, byMarket: new Map() };
    const list = bucket.byMarket.get(offer.market) ?? [];
    if (!list.some((o: Offer) => o.book === offer.book)) list.push(offer);
    bucket.byMarket.set(offer.market, list);
    buckets.set(id, bucket);
  }
  linesMeta.books = [...books];
  linesMeta.unmatched = [...unmatched];

  const injuryMap = injuries?.value ?? {};
  const injuryFor = (teamName: string, id: string, name: string) => {
    const list = injuryMap[teamName] ?? [];
    return list.find((i) => i.id === id) ?? list.find((i) => normName(i.name) === normName(name)) ?? null;
  };

  let hiddenOut = 0;
  const candidates = [...buckets.values()].filter((b) => {
    const roster = rosterById.get(b.id!);
    const feed = injuryFor(b.team!.name, b.id!, b.name);
    const status = feed?.status && feed.status !== "Active" ? feed.status : roster?.injury ?? null;
    if (isUnavailable(status) || roster?.group === "injuredReserveOrOut") {
      hiddenOut += 1;
      return false;
    }
    return true;
  });

  const rows = await mapPool(candidates, 6, async (b): Promise<NflBoardRow> => {
    const id = b.id!;
    const team = b.team!;
    const home = team.id === b.game.home.id;
    const opponent = home ? b.game.away : b.game.home;
    const roster = rosterById.get(id);
    const feed = injuryFor(team.name, id, b.name);
    const status = feed?.status && feed.status !== "Active" ? feed.status : roster?.injury ?? null;
    const lines: NflBoardRow["lines"] = {};
    for (const market of NFL_MARKETS) {
      const chosen = chooseLine(b.byMarket.get(market) ?? []);
      if (chosen) lines[market] = chosen;
    }
    let current: NflLogGame[] = [];
    let previous: NflLogGame[] = [];
    let logError: string | null = null;
    try {
      const [cur, prev] = await Promise.all([loadNflGameLog(id, season, true), loadNflGameLog(id, season - 1, false)]);
      current = cur.value;
      previous = prev.value;
    } catch {
      logError = "Game log unavailable";
    }
    const reg = current.filter((g) => g.seasonType === "regular");
    const h2h = reg.filter((g) => g.oppAbbr === opponent.abbr);
    const h2hLast = previous.filter((g) => g.seasonType === "regular" && g.oppAbbr === opponent.abbr);
    const rates: NflBoardRow["rates"] = {};
    for (const market of NFL_MARKETS) {
      const line = lines[market]?.line ?? null;
      if (line == null) continue;
      rates[market] = {
        l5: nflWindow(reg, market, line, 5),
        l10: nflWindow(reg, market, line, 10),
        season: nflWindow(reg, market, line, null),
        h2h: nflWindow(h2h, market, line, null),
        h2hLast: nflWindow(h2hLast, market, line, null),
      };
    }
    return {
      id,
      name: b.name,
      pos: roster?.pos ?? null,
      teamAbbr: team.abbr,
      opponentAbbr: opponent.abbr,
      home,
      gameId: b.game.id,
      kickoff: b.game.kickoff,
      injury: status ? { status, detail: feed?.detail ?? "" } : null,
      lines,
      rates,
      log: [
        { season, games: current },
        { season: season - 1, games: previous },
      ],
      logError,
    };
  });

  rows.sort((a, b) => a.kickoff.localeCompare(b.kickoff) || a.name.localeCompare(b.name));

  return {
    sport: "nfl",
    date,
    season,
    week: scoreboard.value.week,
    games,
    rows,
    defense: defense?.value ?? {},
    defenseNote: defense ? DEFENSE_NOTE : "Opponent defensive ranks are unavailable because the ESPN team-statistics feed did not return.",
    lines: linesMeta,
    hiddenOut,
    sources: {
      scoreboard: scoreboard.updatedAt,
      injuries: injuries?.updatedAt ?? null,
      defense: defense?.updatedAt ?? null,
    },
    updatedAt: new Date().toISOString(),
  };
}

export async function nflGameCount(date: string): Promise<number> {
  const sb = await loadNflScoreboard(date);
  return sb.value.games.filter((g) => g.etDate === date).length;
}
