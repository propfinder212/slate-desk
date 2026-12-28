import { NextResponse } from "next/server";
import { readLimit } from "@/lib/guards";
import { etDateString, isIsoDate } from "@/lib/names";
import { loadMatchupXRay } from "@/lib/xray";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = readLimit(request, "xray", 30);
  if (limited) return limited;

  const { searchParams } = new URL(request.url);
  const rawDate = searchParams.get("date");
  const date = rawDate?.trim() || etDateString();
  if (!isIsoDate(date) || date < "2026-10-20" || date > "2027-06-30") {
    return NextResponse.json({ error: "Invalid date. Expected YYYY-MM-DD in the 2026-27 season window." }, { status: 400 });
  }

  const away = searchParams.get("away")?.trim() || undefined;
  const home = searchParams.get("home")?.trim() || undefined;
  const gameId = searchParams.get("gameId")?.trim() || undefined;
  const rawSide = searchParams.get("side")?.trim().toLowerCase();
  const side: "away" | "home" = rawSide === "home" ? "home" : "away";

  try {
    const result = await loadMatchupXRay({ date, away, home, gameId, side });
    return NextResponse.json(result, {
      headers: { "cache-control": "public, max-age=60, s-maxage=120" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to build Matchup X-Ray.";
    return NextResponse.json(
      { date, games: [], card: null, error: message },
      { status: 502 },
    );
  }
}
