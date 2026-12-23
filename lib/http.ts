const ALLOWED_HOSTS = new Set([
  "site.api.espn.com",
  "site.web.api.espn.com",
  "api.the-odds-api.com",
  "api.balldontlie.io",
]);

export class HttpError extends Error {
  status: number;
  detail: string;
  constructor(status: number, message: string, detail = "") {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export async function getJson<T>(url: string, timeoutMs = 20000): Promise<{ json: T; headers: Headers }> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) {
    throw new Error("Blocked request host");
  }
  const response = await fetch(parsed, {
    headers: {
      accept: "application/json, text/plain, */*",
      "user-agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.text()).replace(/apiKey=[^&\s"']+/gi, "apiKey=redacted").slice(0, 240);
    } catch {
      detail = "";
    }
    throw new HttpError(response.status, `Request failed (${response.status})`, detail);
  }
  return { json: (await response.json()) as T, headers: response.headers };
}
