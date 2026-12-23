import { createHash, randomBytes } from "node:crypto";
import { sql } from "./db";
import { hashPassword, verifyPassword } from "./passwords";

const COOKIE = "slate_session";
const MONTH = 60 * 60 * 24 * 30;

// Owner/comp list: comma-separated emails that always count as Pro, even without a Stripe subscription.
export function isCompedProEmail(email: string | null | undefined, list = process.env.PRO_COMP_EMAILS ?? ""): boolean {
  const target = (email ?? "").trim().toLowerCase();
  if (target === "") return false;
  return list
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry !== "")
    .includes(target);
}

export type Account = {
  id: string;
  email: string;
  pro: boolean;
};

type UserRow = { id: string; email: string; password_hash: string };
type SessionRow = { user_id: string; email: string; status: string | null; current_period_end: string | null };

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function proActive(status: string | null, end: string | null): boolean {
  if (status !== "active" && status !== "trialing") return false;
  if (!end) return true;
  return new Date(end).getTime() > Date.now();
}

export function sessionCookie(token: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE}=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${MONTH}${secure}`;
}

export function clearCookie(): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secure}`;
}

function readToken(request: Request): string | null {
  const header = request.headers.get("cookie") ?? "";
  const parts = header.split(";").map((part) => part.trim());
  const match = parts.find((part) => part.startsWith(`${COOKIE}=`));
  if (!match) return null;
  const token = match.slice(COOKIE.length + 1);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  return token;
}

export async function currentAccount(request: Request): Promise<Account | null> {
  const token = readToken(request);
  if (!token) return null;
  const rows = await sql<SessionRow>(
    `select s.user_id, u.email, sub.status, sub.current_period_end
     from sessions s
     join users u on u.id = s.user_id
     left join subscriptions sub on sub.user_id = u.id
     where s.token_hash = $1 and s.expires_at > now()`,
    [tokenHash(token)],
  );
  const row = rows[0];
  if (!row) return null;
  const pro = proActive(row.status, row.current_period_end) || isCompedProEmail(row.email);
  return { id: row.user_id, email: row.email, pro };
}

async function openSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await sql("insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '30 days')", [
    tokenHash(token),
    userId,
  ]);
  return token;
}

export async function signup(email: string, password: string): Promise<{ token: string } | { error: string }> {
  const id = crypto.randomUUID();
  const passwordHash = await hashPassword(password);
  try {
    await sql("insert into users (id, email, password_hash) values ($1, $2, $3)", [id, email, passwordHash]);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const code = (error as { code?: string }).code;
    if (code === "23505" || /unique/i.test(message)) return { error: "That email already has an account. Sign in instead." };
    throw error;
  }
  return { token: await openSession(id) };
}

export async function login(email: string, password: string): Promise<{ token: string } | { error: string }> {
  const rows = await sql<UserRow>("select id, email, password_hash from users where email = $1", [email]);
  const user = rows[0];
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return { error: "Email or password is wrong." };
  }
  return { token: await openSession(user.id) };
}

export async function logout(request: Request): Promise<void> {
  const token = readToken(request);
  if (!token) return;
  await sql("delete from sessions where token_hash = $1", [tokenHash(token)]);
}

export async function joinWaitlist(email: string): Promise<"added" | "exists"> {
  const existing = await sql<{ email: string }>("select email from waitlist where email = $1", [email]);
  if (existing[0]) return "exists";
  await sql("insert into waitlist (email) values ($1)", [email]);
  return "added";
}
