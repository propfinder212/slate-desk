import { joinWaitlist } from "@/lib/accounts";
import { clientIp, rateLimit, sameOriginWrite } from "@/lib/guards";
import { normalizeEmail } from "@/lib/passwords";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOriginWrite(request)) return Response.json({ error: "This request was refused." }, { status: 403 });
  if (!rateLimit(`waitlist:${clientIp(request)}`, 8, 10 * 60 * 1000)) {
    return Response.json({ error: "Too many attempts. Wait a few minutes." }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  if (!email) return Response.json({ error: "Enter a real email address." }, { status: 400 });
  const result = await joinWaitlist(email);
  return Response.json({ ok: true, already: result === "exists" });
}
