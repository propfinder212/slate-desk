export function sameOriginWrite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = request.headers.get("origin");
  return origin != null && origin !== "null" && origin !== "";
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  return forwarded.slice(0, 80) || "local";
}

const hits = new Map<string, number[]>();

const MINUTE = 60 * 1000;

export function readLimit(request: Request, bucket: string, limit: number): Response | null {
  if (rateLimit(`${bucket}:${clientIp(request)}`, limit, MINUTE)) return null;
  return Response.json(
    { error: "Too many requests. Wait a minute." },
    { status: 429, headers: { "cache-control": "private, no-store" } },
  );
}

export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((time) => now - time < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export function appOrigin(request: Request): string | null {
  const origin = request.headers.get("origin");
  if (!origin) return null;
  try {
    const url = new URL(origin);
    const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url.origin;
    return null;
  } catch {
    return null;
  }
}
