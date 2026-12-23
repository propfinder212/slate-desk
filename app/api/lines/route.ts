import { viewerIsPro } from "@/lib/entitlement";
import { readLimit } from "@/lib/guards";
import { buildLines } from "@/lib/lines";
import { isIsoDate } from "@/lib/names";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const limited = readLimit(request, "lines", 30);
  if (limited) return limited;
  const date = new URL(request.url).searchParams.get("date") ?? "";
  if (!isIsoDate(date) || date < "2026-10-20" || date > "2027-06-30") {
    return Response.json({ error: "That date is outside the 2026-27 season window." }, { status: 400 });
  }
  try {
    const lines = await buildLines(date);
    if (await viewerIsPro(request)) {
      return Response.json(lines, { headers: { "cache-control": "private, no-store" } });
    }
    const onlyPoints = Object.fromEntries(
      Object.entries(lines.lines)
        .filter(([, row]) => row.points)
        .map(([id, row]) => [id, { points: row.points }]),
    );
    return Response.json({ ...lines, lines: onlyPoints }, { headers: { "cache-control": "private, no-store" } });
  } catch {
    return Response.json(
      { error: "Sportsbook lines could not be loaded. Estimated benchmarks are shown instead." },
      { status: 502, headers: { "cache-control": "private, no-store" } },
    );
  }
}
