const CANON: Record<string, string> = {
  gs: "gsw",
  gsw: "gsw",
  ny: "nyk",
  nyk: "nyk",
  no: "nop",
  nop: "nop",
  sa: "sas",
  sas: "sas",
  wsh: "was",
  was: "was",
  utah: "uta",
  uta: "uta",
  phx: "phx",
  pho: "phx",
  bkn: "bkn",
  brk: "bkn",
  cha: "cha",
  cho: "cha",
};

const TO_ESPN: Record<string, string> = {
  gsw: "GS",
  nyk: "NY",
  nop: "NO",
  sas: "SA",
  was: "WSH",
  uta: "UTAH",
  phx: "PHX",
  bkn: "BKN",
  cha: "CHA",
};

export function canonAbbr(abbr: string | null | undefined): string {
  if (!abbr) return "";
  const key = abbr.trim().toLowerCase();
  return CANON[key] ?? key;
}

export function espnAbbr(abbr: string | null | undefined): string {
  const canon = canonAbbr(abbr);
  if (!canon) return "";
  return TO_ESPN[canon] ?? abbr!.trim().toUpperCase();
}

export function sameTeam(a: string | null | undefined, b: string | null | undefined): boolean {
  return canonAbbr(a) !== "" && canonAbbr(a) === canonAbbr(b);
}

export function normName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normTeamName(value: string): string {
  const base = normName(value).replace(/\bla clippers\b/g, "los angeles clippers");
  return base;
}

/**
 * Sportsbook spellings that differ from the ESPN roster name.
 * Keys and values are normalized with normName.
 */
const PLAYER_ALIASES: Record<string, string> = {
  "airious bailey": "ace bailey",
  "alexandre sarr": "alex sarr",
  "nicolas claxton": "nic claxton",
  "cam johnson": "cameron johnson",
};

/** Drop a trailing team tag such as " (CHA)" (Bovada adds one) and map known aliases. */
export function normOddsPlayerName(value: string): string {
  const stripped = value.replace(/\s*\([A-Za-z]{2,4}\)\s*$/, "");
  const normalized = normName(stripped);
  return PLAYER_ALIASES[normalized] ?? normalized;
}

export function matchPlayerId(
  oddsName: string,
  roster: { id: string; name: string }[],
): string | null {
  const target = normOddsPlayerName(oddsName);
  if (!target) return null;
  const hits = roster.filter((player) => normName(player.name) === target);
  if (hits.length !== 1) return null;
  return hits[0].id;
}

export function etDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function toEtDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return etDateString(parsed);
}

export function seasonEndYear(dateISO: string): number {
  const [yearText, monthText] = dateISO.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return year;
  return month >= 8 ? year + 1 : year;
}

export function seasonLabel(endYear: number): string {
  return `${endYear - 1}-${String(endYear).slice(2)}`;
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function calendarDays(later: string, earlier: string): number | null {
  if (!isIsoDate(later) || !isIsoDate(earlier)) return null;
  const [ay, am, ad] = later.split("-").map(Number);
  const [by, bm, bd] = earlier.split("-").map(Number);
  const a = Date.UTC(ay, am - 1, ad);
  const b = Date.UTC(by, bm - 1, bd);
  return Math.round((a - b) / 86_400_000);
}

export function formatTip(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Time unavailable";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed);
}

export function formatEtStamp(iso: string | null): string {
  if (!iso) return "not loaded";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "not loaded";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(parsed);
}

export function formatAmerican(price: number | null): string {
  if (price == null || !Number.isFinite(price)) return "—";
  const rounded = Math.round(price);
  if (rounded > 0) return `+${rounded}`;
  if (rounded < 0) return `\u2212${Math.abs(rounded)}`;
  return "0";
}

export function formatNumber(value: number | null, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 10 ** digits) / 10 ** digits;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits);
}

export function roundLine(value: number): number {
  return Math.round(value * 10) / 10;
}
