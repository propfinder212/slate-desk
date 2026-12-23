import { lockGame, viewerIsPro } from "@/lib/entitlement";
import { readLimit } from "@/lib/guards";
import { buildLogs } from "@/lib/slate";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = readLimit(request, "logs", 90);
  if (limited) return limited;
  const url = new URL(request.url);
  const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean);
  const opponents = (url.searchParams.get("opponents") ?? "").split(",");
  const includeLast = url.searchParams.get("seasons") === "both";
  const season = Number(url.searchParams.get("season") ?? "");
  if (ids.length === 0 || ids.length > 12) {
    return Response.json({ error: "Request between 1 and 12 players." }, { status: 400 });
  }
  if (!ids.every((id) => /^\d{1,12}$/.test(id))) {
    return Response.json({ error: "Player id is not valid." }, { status: 400 });
  }
  if (opponents.length !== ids.length || !opponents.every((opp) => opp === "-" || /^[A-Za-z]{2,5}$/.test(opp))) {
    return Response.json({ error: "Opponent list does not match the players." }, { status: 400 });
  }
  if (!Number.isInteger(season) || season < 2026 || season > 2028) {
    return Response.json({ error: "Season is not valid." }, { status: 400 });
  }
  const logs = await buildLogs(ids, opponents, season, includeLast);
  const pro = await viewerIsPro(request);
  const visible = pro
    ? logs
    : logs.map((row) => ({ ...row, games: row.games.map(lockGame) }));
  return Response.json({ logs: visible }, { headers: { "cache-control": "private, no-store" } });
}
