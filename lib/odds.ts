import { cached } from "./cache";
import { HttpError, getJson } from "./http";
import { marketFromOddsKey, ODDS_MARKET } from "./markets";
import { normTeamName } from "./names";
import type { BookOffer, MarketKey } from "./types";

const FREE_BOOKS = ["draftkings", "fanduel", "betmgm", "betrivers", "bovada", "betonlineag"];
const PAID_BOOKS = ["fanatics", "williamhill_us"];
const SIX_HOURS = 6 * 60 * 60 * 1000;

const quotaMemory = globalThis as unknown as { oddsQuotaUntil?: number; oddsSkipPaidBooks?: boolean };

export function oddsBookmakers(includePaid: boolean): string {
  return (includePaid ? [...PAID_BOOKS, ...FREE_BOOKS] : FREE_BOOKS).join(",");
}

export function oddsConfigured(): boolean {
  return (process.env.ODDS_API_KEY?.trim() ?? "") !== "";
}

type RawEvent = {
  id?: string;
  home_team?: string;
  away_team?: string;
  commence_time?: string;
  bookmakers?: RawBook[];
};

type RawBook = {
  key?: string;
  title?: string;
  markets?: {
    key?: string;
    last_update?: string;
    outcomes?: { name?: string; description?: string; price?: number; point?: number }[];
  }[];
};

export type RawOffer = BookOffer & { playerName: string; market: MarketKey };

export type GameOdds = {
  eventId: string;
  home: string;
  away: string;
  commence: string;
  offers: RawOffer[];
};


function pickMainLine(outcomes: { name?: string; price?: number; point?: number }[]): {
  line: number;
  overPrice: number | null;
  underPrice: number | null;
} | null {
  const groups = new Map<number, { over: number | null; under: number | null }>();
  for (const outcome of outcomes) {
    if (typeof outcome.point !== "number" || !Number.isFinite(outcome.point)) continue;
    const side = (outcome.name ?? "").toLowerCase();
    if (side !== "over" && side !== "under") continue;
    const group = groups.get(outcome.point) ?? { over: null, under: null };
    const price = typeof outcome.price === "number" && Number.isFinite(outcome.price) ? outcome.price : null;
    if (side === "over") group.over = price;
    else group.under = price;
    groups.set(outcome.point, group);
  }
  let best: { line: number; over: number | null; under: number | null; score: number } | null = null;
  for (const [line, group] of groups) {
    if (group.over == null && group.under == null) continue;
    const anchor = group.over ?? group.under ?? 0;
    const score = Math.abs(anchor - -110) + (group.over == null || group.under == null ? 50 : 0);
    if (!best || score < best.score - 1e-9 || (Math.abs(score - best.score) <= 1e-9 && line < best.line)) {
      best = { line, over: group.over, under: group.under, score };
    }
  }
  if (!best) return null;
  return { line: best.line, overPrice: best.over, underPrice: best.under };
}

export function parseEventOdds(event: RawEvent): GameOdds | null {
  if (!event.id || !event.home_team || !event.away_team) return null;
  const offers: RawOffer[] = [];
  for (const book of event.bookmakers ?? []) {
    if (!book.key || !book.title) continue;
    for (const market of book.markets ?? []) {
      const marketKey = market.key ? marketFromOddsKey(market.key) : null;
      if (!marketKey) continue;
      const byPlayer = new Map<string, { name?: string; price?: number; point?: number }[]>();
      for (const outcome of market.outcomes ?? []) {
        const name = outcome.description?.trim();
        if (!name) continue;
        const list = byPlayer.get(name) ?? [];
        list.push(outcome);
        byPlayer.set(name, list);
      }
      for (const [playerName, outcomes] of byPlayer) {
        const picked = pickMainLine(outcomes);
        if (!picked) continue;
        offers.push({
          playerName,
          market: marketKey,
          book: book.key,
          title: book.title,
          line: picked.line,
          overPrice: picked.overPrice,
          underPrice: picked.underPrice,
          updatedAt: market.last_update ?? null,
        });
      }
    }
  }
  return {
    eventId: event.id,
    home: event.home_team,
    away: event.away_team,
    commence: event.commence_time ?? "",
    offers,
  };
}

export type GameMarketResult = {
  configured: boolean;
  error: string | null;
  updatedAt: string | null;
  requestsRemaining: number | null;
  fanaticsSeen: boolean;
  books: { key: string; title: string }[];
  offers: RawOffer[];
};

function classifyOddsFailure(status: number, detail: string): "quota" | "key" | "paid-book" | "market" | "other" {
  const text = detail.toLowerCase();
  if (status === 429 || /quota|usage credit|out_of_usage|exceeded/.test(text)) return "quota";
  if (status === 401 && /invalid api key|api key/.test(text)) return "key";
  if ((status === 401 || status === 422) && /fanatics|williamhill|paid plan|subscription|bookmaker/.test(text)) return "paid-book";
  if ((status === 401 || status === 422) && /market/.test(text)) return "market";
  return "other";
}

function oddsFailureMessage(kind: ReturnType<typeof classifyOddsFailure>): string {
  if (kind === "quota") return "The Odds API monthly quota is used up. Estimated lines are shown instead.";
  if (kind === "key") return "The Odds API rejected the key. Estimated lines are shown instead.";
  if (kind === "market") return "This market is not included on the current Odds API plan. Estimated lines are shown instead.";
  if (kind === "paid-book") return "Fanatics is not available on this Odds API plan. Estimated lines are shown when no other book has a price.";
  return "Sportsbook lines are unavailable right now. Estimated lines are shown instead.";
}

function quotaBlocked(): boolean {
  return (quotaMemory.oddsQuotaUntil ?? 0) > Date.now();
}

function blockQuota(): void {
  quotaMemory.oddsQuotaUntil = Date.now() + SIX_HOURS;
}

function emptyGameMarket(partial: Partial<GameMarketResult>): GameMarketResult {
  return {
    configured: false,
    error: null,
    updatedAt: null,
    requestsRemaining: null,
    fanaticsSeen: false,
    books: [],
    offers: [],
    ...partial,
  };
}

function numberHeader(headers: Headers): number | null {
  const header = headers.get("x-requests-remaining");
  if (!header) return null;
  const value = Number(header);
  return Number.isFinite(value) ? value : null;
}

async function oddsGet<T>(path: string, params: Record<string, string>): Promise<{ json: T; headers: Headers }> {
  const apiKey = process.env.ODDS_API_KEY?.trim() ?? "";
  const url = new URL(`https://api.the-odds-api.com${path}`);
  url.searchParams.set("apiKey", apiKey);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return getJson<T>(url.toString());
}

async function loadEvents(): Promise<RawEvent[]> {
  const result = await cached("odds:nba:events", SIX_HOURS, async () => {
    const response = await oddsGet<RawEvent[]>("/v4/sports/basketball_nba/events", { dateFormat: "iso" });
    return (response.json ?? []).filter((event) => event.id && /^[A-Za-z0-9]+$/.test(event.id));
  });
  return result.value;
}

async function fetchEventMarket(eventId: string, market: MarketKey, includePaid: boolean): Promise<GameMarketResult> {
  const response = await oddsGet<RawEvent>(`/v4/sports/basketball_nba/events/${eventId}/odds`, {
    regions: "us",
    bookmakers: oddsBookmakers(includePaid),
    markets: ODDS_MARKET[market],
    oddsFormat: "american",
    dateFormat: "iso",
  });
  const remaining = numberHeader(response.headers);
  if (remaining === 0) blockQuota();
  const parsed = parseEventOdds(response.json);
  const offers = (parsed?.offers ?? []).filter((offer) => offer.market === market);
  const books = new Map<string, string>();
  for (const offer of offers) books.set(offer.book, offer.title);
  return emptyGameMarket({
    configured: true,
    updatedAt: new Date().toISOString(),
    requestsRemaining: remaining,
    fanaticsSeen: offers.some((offer) => offer.book === "fanatics"),
    books: [...books.entries()].map(([key, title]) => ({ key, title })),
    offers,
  });
}

export async function loadGameMarket(home: string, away: string, market: MarketKey): Promise<GameMarketResult> {
  if (!oddsConfigured()) return emptyGameMarket({ configured: false });
  if (quotaBlocked()) {
    return emptyGameMarket({
      configured: true,
      error: oddsFailureMessage("quota"),
    });
  }
  let events: RawEvent[];
  try {
    events = await loadEvents();
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 0;
    const detail = error instanceof HttpError ? error.detail : "";
    const kind = classifyOddsFailure(status, detail);
    if (kind === "quota") blockQuota();
    return emptyGameMarket({ configured: true, error: oddsFailureMessage(kind) });
  }
  const matched = events.find(
    (event) =>
      event.home_team &&
      event.away_team &&
      normTeamName(event.home_team) === normTeamName(home) &&
      normTeamName(event.away_team) === normTeamName(away),
  );
  if (!matched?.id) {
    return emptyGameMarket({
      configured: true,
      updatedAt: new Date().toISOString(),
      error: null,
    });
  }
  const includePaid = quotaMemory.oddsSkipPaidBooks !== true;
  const cacheKey = `odds:nba:${matched.id}:${market}:${includePaid ? "paid" : "free"}`;
  try {
    const result = await cached(cacheKey, SIX_HOURS, () => fetchEventMarket(matched.id!, market, includePaid));
    return { ...result.value, updatedAt: result.updatedAt };
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 0;
    const detail = error instanceof HttpError ? error.detail : "";
    const kind = classifyOddsFailure(status, detail);
    if (kind === "paid-book" && includePaid) {
      quotaMemory.oddsSkipPaidBooks = true;
      try {
        const retry = await cached(`odds:nba:${matched.id}:${market}:free`, SIX_HOURS, () =>
          fetchEventMarket(matched.id!, market, false),
        );
        return { ...retry.value, updatedAt: retry.updatedAt };
      } catch (retryError) {
        const retryStatus = retryError instanceof HttpError ? retryError.status : 0;
        const retryDetail = retryError instanceof HttpError ? retryError.detail : "";
        const retryKind = classifyOddsFailure(retryStatus, retryDetail);
        if (retryKind === "quota") blockQuota();
        return emptyGameMarket({ configured: true, error: oddsFailureMessage(retryKind) });
      }
    }
    if (kind === "quota") blockQuota();
    const failed = emptyGameMarket({ configured: true, error: oddsFailureMessage(kind) });
    if (kind === "market" || kind === "quota") {
      await cached(cacheKey, SIX_HOURS, async () => failed);
    }
    return failed;
  }
}

export function matchOddsGame(
  games: GameOdds[],
  homeName: string,
  awayName: string,
): GameOdds | null {
  const home = normTeamName(homeName);
  const away = normTeamName(awayName);
  return (
    games.find((game) => normTeamName(game.home) === home && normTeamName(game.away) === away) ?? null
  );
}

