import { viewerIsPro } from "@/lib/entitlement";
import { readLimit } from "@/lib/guards";
import { isIsoDate } from "@/lib/names";
import { buildNflBoard } from "@/lib/nfl";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = readLimit(request, "nfl", 20);
  if (limited) return limited;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isIsoDate(date) || date < "2026-08-01" || date > "2027-02-28") {
    return Response.json({ error: "That date is outside the 2026 NFL season window." }, { status: 400 });
  }
  if (!(await viewerIsPro(request))) {
    return Response.json(
      { sport: "nfl", date, locked: true, error: "NFL props are on Pro.", upgrade: "/pricing", games: [], rows: [] },
      { headers: { "cache-control": "private, no-store" } },
    );
  }
  try {
    const board = await buildNflBoard(date);
    return Response.json(board, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return Response.json(
      { error: "The NFL board could not be loaded from ESPN. No stats are shown in its place." },
      { status: 502, headers: { "cache-control": "private, no-store" } },
    );
  }
}
