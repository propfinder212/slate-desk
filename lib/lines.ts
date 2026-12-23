import { selectLine } from "./books";
import { cached } from "./cache";
import { loadRosters, loadScoreboard } from "./espn";
import { HttpError } from "./http";
import { MARKET_KEYS, ODDS_MARKET, marketFromOddsKey } from "./markets";
import { matchPlayerId, normTeamName, toEtDate } from "./names";
import { oddsConfigured, parseEventOdds, type RawOffer } from "./odds";
import type { BookOffer, MarketKey } from "./types";

/**
 * Real sportsbook player-prop lines for the board.
 * PropLine (PROPLINE_API_KEY) is preferred because its free plan lists Fanatics props.
 * The Odds API (ODDS_API_KEY) is the fallback; its free plan does not include Fanatics.
 * With neither key, nothing is fetched and the board keeps its estimated benchmarks.
 */

export type OddsProvider = "propline" | "oddsapi";

export type PostedLine = {
  line: number;
  book: string;
  bookTitle: string;
  label: string;
  overPrice: number | null;
  fallback: boolean;
  note: string | null;
};

export type LinesResponse = {
  date: string;
  configured: boolean;
  provider: OddsProvider | null;
  providerLabel: string | null;
  error: string | null;
  updatedAt: string | null;
  fanaticsSeen: boolean;
  books: { key: string; title: string }[];
  games: number;
  matchedPlayers: number;
  unmatched: string[];
  /** ESPN player id -> market -> posted line chosen with Fanatics first. */
  lines: Record<string, Partial<Record<MarketKey, PostedLine>>>;
};

const BOOKMAKERS = "fanatics,draftkings,fanduel,betmgm,betrivers,bovada,betonlineag,williamhill_us";
const ALL_MARKETS = MARKET_KEYS.map((market) => ODDS_MARKET[market]).join(",");
const PROPLINE_TTL = 15 * 60 * 1000;
const ODDSAPI_TTL = 60 * 60 * 1000;
const SIX_HOURS = 6 * 60 * 60 * 1000;

const memory = globalThis as unknown as {
  linesQuotaUntil?: Partial<Record<OddsProvider, number>>;
  linesSkipPaidBooks?: boolean;
};

export function linesProvider(): OddsProvider | null {
  if ((process.env.PROPLINE_API_KEY?.trim() ?? "") !== "") return "propline";
  if (oddsConfigured()) return "oddsapi";
  return null;
}

function providerLabel(provider: OddsProvider | null): string | null {
  if (provider === "propline") return "PropLine";
  if (provider === "oddsapi") return "The Odds API";
  return null;
}

type RawEvent = {
  id?: string | number;
  home_team?: string;
  away_team?: string;
  commence_time?: string;
  bookmakers?: RawBook[];
};

type RawBook = NonNullable<Parameters<typeof parseEventOdds>[0]["bookmakers"]>[number];
type RawMarket = NonNullable<RawBook["markets"]>[number] & {
  /** PropLine marks each market "main", "alternate", or "milestone". The Odds API omits it. */
  line_type?: string | null;
  suspended_at?: string | null;
};

function empty(date: string, partial: Partial<LinesResponse>): LinesResponse {
  return {
    date,
    configured: false,
    provider: null,
    providerLabel: null,
    error: null,
    updatedAt: null,
    fanaticsSeen: false,
    books: [],
    games: 0,
    matchedPlayers: 0,
    unmatched: [],
    lines: {},
    ...partial,
  };
}

function quotaBlocked(provider: OddsProvider): boolean {
  return (memory.linesQuotaUntil?.[provider] ?? 0) > Date.now();
}

function blockQuota(provider: OddsProvider): void {
  memory.linesQuotaUntil = { ...(memory.linesQuotaUntil ?? {}), [provider]: Date.now() + SIX_HOURS };
}

function failureMessage(provider: OddsProvider, status: number, detail: string): { message: string; quota: boolean } {
  const name = providerLabel(provider);
  const text = detail.toLowerCase();
  if (status === 429 || /quota|usage credit|out_of_usage|exceeded|daily_limit/.test(text)) {
    return { message: `${name} quota is used up. Estimated benchmarks are shown instead.`, quota: true };
  }
  if (status === 401 || status === 403) {
    return { message: `${name} rejected the key. Estimated benchmarks are shown instead.`, quota: false };
  }
  return { message: `Sportsbook lines from ${name} are unavailable right now. Estimated benchmarks are shown instead.`, quota: false };
}

async function fetchJson(url: URL, headers: Record<string, string>): Promise<{ json: unknown; status: number }> {
  const response = await fetch(url, {
    headers: { accept: "application/json", "accept-encoding": "gzip", ...headers },
    signal: AbortSignal.timeout(25000),
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.text()).replace(/apiKey=[^&\s"']+/gi, "apiKey=redacted").slice(0, 240);
    } catch {
      detail = "";
    }
    throw new HttpError(response.status, `Request failed (${response.status})`, detail);
  }
  return { json: await response.json(), status: response.status };
}

function asEvents(json: unknown): RawEvent[] {
  if (Array.isArray(json)) return json as RawEvent[];
  if (json && typeof json === "object" && Array.isArray((json as { data?: unknown }).data)) {
    return (json as { data: RawEvent[] }).data;
  }
  return [];
}

async function loadPropLine(): Promise<RawEvent[]> {
  const url = new URL("https://api.prop-line.com/v1/sports/basketball_nba/odds");
  url.searchParams.set("markets", ALL_MARKETS);
  url.searchParams.set("bookmakers", BOOKMAKERS);
  const key = process.env.PROPLINE_API_KEY?.trim() ?? "";
  const result = await cached("lines:propline:nba", PROPLINE_TTL, async () => {
    const response = await fetchJson(url, { "x-api-key": key });
    return asEvents(response.json);
  });
  return result.value;
}

type OddsApiEvent = { id?: string; home_team?: string; away_team?: string; commence_time?: string };

async function loadOddsApi(date: string): Promise<RawEvent[]> {
  const key = process.env.ODDS_API_KEY?.trim() ?? "";
  const list = await cached("lines:oddsapi:events", SIX_HOURS, async () => {
    const url = new URL("https://api.the-odds-api.com/v4/sports/basketball_nba/events");
    url.searchParams.set("apiKey", key);
    url.searchParams.set("dateFormat", "iso");
    const response = await fetchJson(url, {});
    return asEvents(response.json) as OddsApiEvent[];
  });
  const events = list.value.filter(
    (event) => event.id && /^[A-Za-z0-9]+$/.test(event.id) && event.commence_time && toEtDate(event.commence_time) === date,
  );
  const includePaid = memory.linesSkipPaidBooks !== true;
  const out: RawEvent[] = [];
  for (const event of events) {
    const fetchOne = async (paid: boolean) => {
      const url = new URL(`https://api.the-odds-api.com/v4/sports/basketball_nba/events/${event.id}/odds`);
      url.searchParams.set("apiKey", key);
      url.searchParams.set("regions", "us");
      url.searchParams.set(
        "bookmakers",
        paid ? BOOKMAKERS : "draftkings,fanduel,betmgm,betrivers,bovada,betonlineag",
      );
      url.searchParams.set("markets", ALL_MARKETS);
      url.searchParams.set("oddsFormat", "american");
      url.searchParams.set("dateFormat", "iso");
      const response = await fetchJson(url, {});
      return response.json as RawEvent;
    };
    const result = await cached(`lines:oddsapi:${event.id}:${includePaid ? "paid" : "free"}`, ODDSAPI_TTL, async () => {
      try {
        return await fetchOne(includePaid);
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 0;
        const detail = error instanceof HttpError ? error.detail.toLowerCase() : "";
        if (includePaid && (status === 401 || status === 422) && /fanatics|williamhill|paid|subscription|bookmaker/.test(detail)) {
          memory.linesSkipPaidBooks = true;
          return fetchOne(false);
        }
        throw error;
      }
    });
    if (result.value && typeof result.value === "object") out.push(result.value);
  }
  return out;
}

function offersFrom(events: RawEvent[], date: string): { offers: (RawOffer & { home: string; away: string })[]; games: number } {
  const offers: (RawOffer & { home: string; away: string })[] = [];
  let games = 0;
  for (const event of events) {
    if (!event.commence_time || toEtDate(event.commence_time) !== date) continue;
    const parsed = parseEventOdds({
      ...event,
      id: event.id == null ? undefined : String(event.id),
      bookmakers: (event.bookmakers ?? []).map((book) => ({
        ...book,
        markets: ((book.markets ?? []) as RawMarket[])
          // PropLine lists alternate ladders and milestone ("2+ Assists") markets under the same
          // market key as the main over/under. Keep only the main line.
          .filter((market) => (market.line_type == null || market.line_type === "main") && !market.suspended_at)
          .map((market) => ({
          ...market,
          // Alternate ladders and DFS flavors are separate market keys and are never mixed in.
          key: market.key && marketFromOddsKey(market.key) ? market.key : undefined,
        })),
      })),
    });
    if (!parsed) continue;
    games += 1;
    for (const offer of parsed.offers) offers.push({ ...offer, home: parsed.home, away: parsed.away });
  }
  return { offers, games };
}

export async function buildLines(date: string): Promise<LinesResponse> {
  const provider = linesProvider();
  if (!provider) return empty(date, { configured: false });
  const base = { configured: true, provider, providerLabel: providerLabel(provider) };
  if (quotaBlocked(provider)) {
    return empty(date, { ...base, error: `${providerLabel(provider)} quota is used up. Estimated benchmarks are shown instead.` });
  }

  const scoreboard = await loadScoreboard(date);
  const games = scoreboard.value.games;
  if (games.length === 0) return empty(date, { ...base, updatedAt: new Date().toISOString() });

  let events: RawEvent[];
  try {
    events = provider === "propline" ? await loadPropLine() : await loadOddsApi(date);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 0;
    const detail = error instanceof HttpError ? error.detail : "";
    const failure = failureMessage(provider, status, detail);
    if (failure.quota) blockQuota(provider);
    return empty(date, { ...base, error: failure.message });
  }

  const { offers, games: providerGames } = offersFrom(events, date);
  const abbrs = games.flatMap((game) => [game.home.abbr, game.away.abbr]);
  const rosters = await loadRosters(abbrs);
  const rosterByAbbr = new Map(rosters.map((roster) => [roster.abbr.toUpperCase(), roster.players]));

  const byPlayer = new Map<string, Partial<Record<MarketKey, BookOffer[]>>>();
  const books = new Map<string, string>();
  const unmatched = new Set<string>();
  let fanaticsSeen = false;

  for (const offer of offers) {
    const game = games.find(
      (item) =>
        normTeamName(item.home.name) === normTeamName(offer.home) &&
        normTeamName(item.away.name) === normTeamName(offer.away),
    );
    if (!game) continue;
    const roster = [
      ...(rosterByAbbr.get(game.home.abbr.toUpperCase()) ?? []),
      ...(rosterByAbbr.get(game.away.abbr.toUpperCase()) ?? []),
    ];
    const id = matchPlayerId(offer.playerName, roster);
    if (!id) {
      if (unmatched.size < 20) unmatched.add(offer.playerName);
      continue;
    }
    books.set(offer.book, offer.title);
    if (offer.book === "fanatics") fanaticsSeen = true;
    const bucket = byPlayer.get(id) ?? {};
    const list = bucket[offer.market] ?? [];
    if (!list.some((item) => item.book === offer.book)) {
      list.push({
        book: offer.book,
        title: offer.title,
        line: offer.line,
        overPrice: offer.overPrice,
        underPrice: offer.underPrice,
        updatedAt: offer.updatedAt,
      });
    }
    bucket[offer.market] = list;
    byPlayer.set(id, bucket);
  }

  const lines: LinesResponse["lines"] = {};
  for (const [id, bucket] of byPlayer) {
    const row: Partial<Record<MarketKey, PostedLine>> = {};
    for (const market of MARKET_KEYS) {
      const selected = selectLine(bucket[market] ?? [], "fanatics");
      if (!selected) continue;
      row[market] = {
        line: selected.line,
        book: selected.book,
        bookTitle: selected.bookTitle,
        label: selected.book === "consensus" ? selected.label : selected.bookTitle,
        overPrice: selected.overPrice,
        fallback: selected.fallback,
        note: selected.note,
      };
    }
    lines[id] = row;
  }

  return empty(date, {
    ...base,
    updatedAt: new Date().toISOString(),
    fanaticsSeen,
    books: [...books.entries()].map(([key, title]) => ({ key, title })),
    games: providerGames,
    matchedPlayers: Object.keys(lines).length,
    unmatched: [...unmatched],
    lines,
  });
}
