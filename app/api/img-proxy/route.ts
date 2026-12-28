import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ALLOWED_HOST = "a.espncdn.com";
const ALLOWED_PREFIXES = ["/i/", "/combiner/"];

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const raw = searchParams.get("url")?.trim();
  if (!raw) {
    return NextResponse.json({ error: "Missing url parameter." }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return NextResponse.json({ error: "Invalid url." }, { status: 400 });
  }

  if (
    target.protocol !== "https:" ||
    target.hostname !== ALLOWED_HOST ||
    !ALLOWED_PREFIXES.some((prefix) => target.pathname.startsWith(prefix))
  ) {
    return NextResponse.json({ error: "URL not allowed." }, { status: 403 });
  }

  try {
    const upstream = await fetch(target.toString(), {
      headers: { accept: "image/png,image/webp,image/*;q=0.8" },
      signal: AbortSignal.timeout(10000),
      cache: "force-cache",
    });
    if (!upstream.ok) {
      return new NextResponse(null, { status: upstream.status });
    }
    const contentType = upstream.headers.get("content-type") ?? "image/png";
    if (!contentType.startsWith("image/")) {
      return NextResponse.json({ error: "Upstream response is not an image." }, { status: 502 });
    }
    const bytes = await upstream.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "public, max-age=86400, s-maxage=86400",
        "access-control-allow-origin": "*",
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
