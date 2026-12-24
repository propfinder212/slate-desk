import { loadScoreboard } from "@/lib/espn";
import { readLimit } from "@/lib/guards";
import { isIsoDate } from "@/lib/names";
import { nflGameCount } from "@/lib/nfl";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Game counts per sport for a date, used by the sport tabs and to pick a default sport. */
export async function GET(request: Request) {
  const limited = readLimit(request, "counts", 40);
  if (limited) return limited;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isIsoDate(date)) return Response.json({ error: "Date is not valid." }, { status: 400 });
  const [nba, nfl] = await Promise.all([
    loadScoreboard(date).then((r) => r.value.games.length).catch(() => null),
    nflGameCount(date).catch(() => null),
  ]);
  return Response.json({ date, nba, nfl }, { headers: { "cache-control": "private, no-store" } });
}
