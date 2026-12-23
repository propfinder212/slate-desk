import { login, sessionCookie } from "@/lib/accounts";
import { clientIp, rateLimit, sameOriginWrite } from "@/lib/guards";
import { normalizeEmail, validPassword } from "@/lib/passwords";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOriginWrite(request)) return Response.json({ error: "This request was refused." }, { status: 403 });
  if (!rateLimit(`login:${clientIp(request)}`, 12, 10 * 60 * 1000)) {
    return Response.json({ error: "Too many sign-in attempts. Wait a few minutes." }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  const email = normalizeEmail(body?.email);
  const password = validPassword(body?.password);
  if (!email || !password) return Response.json({ error: "Email or password is wrong." }, { status: 401 });
  const result = await login(email, password);
  if ("error" in result) return Response.json({ error: result.error }, { status: 401 });
  return Response.json({ ok: true }, { headers: { "set-cookie": sessionCookie(result.token) } });
}
