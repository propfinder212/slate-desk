import { searchPlayers } from "@/lib/espn";
import { readLimit } from "@/lib/guards";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = readLimit(request, "search", 60);
  if (limited) return limited;
  const query = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 40);
  if (query.length < 2) {
    return Response.json({ hits: [] }, { headers: { "cache-control": "private, no-store" } });
  }
  try {
    const hits = await searchPlayers(query);
    return Response.json({ hits }, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return Response.json(
      { hits: [], error: "Player search is unavailable." },
      { status: 200, headers: { "cache-control": "private, no-store" } },
    );
  }
}
