import { sessionCookie, signup } from "@/lib/accounts";
import { clientIp, rateLimit, sameOriginWrite } from "@/lib/guards";
import { normalizeEmail, validPassword } from "@/lib/passwords";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOriginWrite(request)) return Response.json({ error: "This request was refused." }, { status: 403 });
  if (!rateLimit(`signup:${clientIp(request)}`, 8, 10 * 60 * 1000)) {
    return Response.json({ error: "Too many sign-up attempts. Wait a few minutes." }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  const password = validPassword(body?.password);
  if (!email || !password) {
    return Response.json({ error: "Use a real email and a password of 10 to 72 characters." }, { status: 400 });
  }
  const result = await signup(email, password);
  if ("error" in result) return Response.json({ error: result.error }, { status: 409 });
  return Response.json({ ok: true }, { headers: { "set-cookie": sessionCookie(result.token) } });
}
