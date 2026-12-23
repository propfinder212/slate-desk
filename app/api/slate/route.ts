import { lockDefense, viewerIsPro } from "@/lib/entitlement";
import { readLimit } from "@/lib/guards";
import { isIsoDate } from "@/lib/names";
import { buildSlate } from "@/lib/slate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = readLimit(request, "slate", 20);
  if (limited) return limited;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isIsoDate(date) || date < "2026-10-20" || date > "2027-06-30") {
    return Response.json({ error: "That date is outside the 2026-27 season window." }, { status: 400 });
  }
  try {
    const slate = await buildSlate(date, true);
    if (await viewerIsPro(request)) {
      return Response.json(slate, { headers: { "cache-control": "private, no-store" } });
    }
    const defense = Object.fromEntries(Object.entries(slate.defense).map(([abbr, team]) => [abbr, lockDefense(team)]));
    const players = slate.players.map((player) => ({
      ...player,
      offers: player.offers.points ? { points: player.offers.points } : {},
    }));
    return Response.json({ ...slate, defense, players }, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return Response.json(
      { error: "The slate could not be loaded from ESPN. No stats are shown in its place." },
      { status: 502, headers: { "cache-control": "private, no-store" } },
    );
  }
}
