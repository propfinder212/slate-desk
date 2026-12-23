import { lockDefense, lockGame, viewerIsPro } from "@/lib/entitlement";
import { readLimit } from "@/lib/guards";
import { etDateString, isIsoDate } from "@/lib/names";
import { buildPlayer } from "@/lib/player";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const limited = readLimit(request, "player", 30);
  if (limited) return limited;
  const { id } = await context.params;
  if (!/^\d{1,12}$/.test(id)) {
    return Response.json({ error: "Player id is not valid." }, { status: 400 });
  }
  const requested = new URL(request.url).searchParams.get("date") ?? etDateString();
  if (!isIsoDate(requested) || requested < "2026-10-20" || requested > "2027-06-30") {
    return Response.json({ error: "That date is outside the 2026-27 season window." }, { status: 400 });
  }
  try {
    const player = await buildPlayer(id, requested, true);
    if (!player) {
      return Response.json({ error: "Player data is unavailable." }, { status: 404 });
    }
    if (await viewerIsPro(request)) {
      return Response.json(player, { headers: { "cache-control": "private, no-store" } });
    }
    return Response.json(
      {
        ...player,
        games: player.games.map(lockGame),
        defense: player.defense ? lockDefense(player.defense) : null,
        offers: player.offers.points ? { points: player.offers.points } : {},
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch {
    return Response.json(
      { error: "This player's game log could not be loaded. No stats are shown in its place." },
      { status: 502, headers: { "cache-control": "private, no-store" } },
    );
  }
}
