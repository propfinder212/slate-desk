import { viewerIsPro } from "@/lib/entitlement";
import { licensedConfigured, licensedGames } from "@/lib/licensed";
import { sportById } from "@/lib/sports";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const sport = sportById(url.searchParams.get("sport") ?? "");
  const date = url.searchParams.get("date") ?? "";
  if (!sport || sport.id === "nba" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return Response.json({ error: "Sport or date is not valid." }, { status: 400 });
  }
  if (!(await viewerIsPro(request))) {
    return Response.json({
      sport: sport.id,
      locked: true,
      configured: licensedConfigured(),
      games: [],
      error: null,
    });
  }
  const slate = await licensedGames(sport.id, date);
  return Response.json({ ...slate, locked: false });
}
