import { clearCookie, logout } from "@/lib/accounts";
import { sameOriginWrite } from "@/lib/guards";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOriginWrite(request)) return Response.json({ error: "This request was refused." }, { status: 403 });
  await logout(request);
  return Response.json({ ok: true }, { headers: { "set-cookie": clearCookie() } });
}
