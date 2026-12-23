import { marketIsFree, upgradePayload, viewerIsPro } from "@/lib/entitlement";
import { readLimit } from "@/lib/guards";
import { isMarketKey } from "@/lib/markets";
import { loadGameMarket } from "@/lib/odds";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = readLimit(request, "odds", 20);
  if (limited) return limited;
  const url = new URL(request.url);
  const home = cleanTeam(url.searchParams.get("home"));
  const away = cleanTeam(url.searchParams.get("away"));
  const market = url.searchParams.get("market") ?? "";
  if (!home || !away || !isMarketKey(market)) {
    return Response.json({ error: "Game or market is not valid." }, { status: 400, headers: { "cache-control": "private, no-store" } });
  }
  if (!marketIsFree(market) && !(await viewerIsPro(request))) {
    return Response.json(upgradePayload(market), { status: 403, headers: { "cache-control": "private, no-store" } });
  }
  try {
    const result = await loadGameMarket(home, away, market);
    return Response.json(result, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return Response.json(
      {
        configured: true,
        error: "Sportsbook lines are unavailable right now. Estimated lines are shown instead.",
        updatedAt: null,
        requestsRemaining: null,
        fanaticsSeen: false,
        books: [],
        offers: [],
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  }
}

function cleanTeam(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length < 3 || trimmed.length > 48) return null;
  if (!/^[A-Za-z0-9 .&'-]+$/.test(trimmed)) return null;
  return trimmed;
}
