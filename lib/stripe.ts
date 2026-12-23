import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "./db";

export function stripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_PRICE_ID?.trim());
}

export function verifyStripeSignature(payload: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const timestamp = header.split(",").map((part) => part.trim()).find((part) => part.startsWith("t="))?.slice(2);
  if (!timestamp || !/^\d+$/.test(timestamp)) return false;
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (age > 300) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${payload}`).digest("hex");
  const signatures = header
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1="))
    .map((part) => part.slice(3));
  return signatures.some((signature) => {
    const left = Buffer.from(signature);
    const right = Buffer.from(expected);
    if (left.length !== right.length) return false;
    return timingSafeEqual(left, right);
  });
}

async function stripeRequest(path: string, method: "GET" | "POST", params?: Record<string, string>): Promise<Record<string, unknown>> {
  const key = process.env.STRIPE_SECRET_KEY?.trim() ?? "";
  if (!key) throw new Error("Stripe is not configured");
  const response = await fetch(`https://api.stripe.com${path}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(params ? { "content-type": "application/x-www-form-urlencoded" } : {}),
    },
    body: params ? new URLSearchParams(params) : undefined,
  });
  const json = (await response.json()) as { error?: { message?: string } };
  if (!response.ok) {
    const message = json.error?.message?.slice(0, 180) || "Stripe rejected the request.";
    throw new Error(message);
  }
  return json as Record<string, unknown>;
}

export async function createCheckout(userId: string, email: string, origin: string): Promise<string> {
  const price = process.env.STRIPE_PRICE_ID?.trim() ?? "";
  const session = await stripeRequest("/v1/checkout/sessions", "POST", {
    mode: "subscription",
    "line_items[0][price]": price,
    "line_items[0][quantity]": "1",
    success_url: `${origin}/account?checkout=success`,
    cancel_url: `${origin}/pricing`,
    customer_email: email,
    client_reference_id: userId,
    "metadata[user_id]": userId,
  });
  const url = session.url;
  if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("Stripe did not return a checkout link.");
  return url;
}

export async function createPortal(customerId: string, origin: string): Promise<string> {
  if (!/^cus_[A-Za-z0-9]+$/.test(customerId)) throw new Error("No Stripe customer is stored for this account.");
  const session = await stripeRequest("/v1/billing_portal/sessions", "POST", {
    customer: customerId,
    return_url: `${origin}/account`,
  });
  const url = session.url;
  if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("Stripe did not return a billing link.");
  return url;
}

export async function customerIdFor(userId: string): Promise<string | null> {
  const rows = await sql<{ stripe_customer_id: string | null }>(
    "select stripe_customer_id from subscriptions where user_id = $1",
    [userId],
  );
  return rows[0]?.stripe_customer_id ?? null;
}

type StripeSubscription = {
  id?: string;
  customer?: string;
  status?: string;
  current_period_end?: number;
};

export async function applySubscription(userId: string, subscriptionId: string, customerId: string | null): Promise<void> {
  if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) return;
  const subscription = (await stripeRequest(`/v1/subscriptions/${subscriptionId}`, "GET")) as StripeSubscription;
  const status = subscription.status ?? "incomplete";
  const end = typeof subscription.current_period_end === "number" ? new Date(subscription.current_period_end * 1000).toISOString() : null;
  const customer = typeof subscription.customer === "string" ? subscription.customer : customerId;
  await sql(
    `insert into subscriptions (user_id, status, stripe_customer_id, stripe_subscription_id, current_period_end)
     values ($1, $2, $3, $4, $5)
     on conflict (user_id) do update set
       status = excluded.status,
       stripe_customer_id = coalesce(excluded.stripe_customer_id, subscriptions.stripe_customer_id),
       stripe_subscription_id = excluded.stripe_subscription_id,
       current_period_end = excluded.current_period_end`,
    [userId, status, customer, subscription.id ?? subscriptionId, end],
  );
}

export async function applyWebhook(event: { type?: string; data?: { object?: Record<string, unknown> } }): Promise<void> {
  const object = event.data?.object ?? {};
  if (event.type === "checkout.session.completed") {
    const userId = typeof object.client_reference_id === "string" ? object.client_reference_id : typeof object.metadata === "object" && object.metadata && "user_id" in object.metadata ? String((object.metadata as { user_id?: string }).user_id ?? "") : "";
    const subscriptionId = typeof object.subscription === "string" ? object.subscription : "";
    const customerId = typeof object.customer === "string" ? object.customer : null;
    if (userId && subscriptionId) await applySubscription(userId, subscriptionId, customerId);
    return;
  }
  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const subscriptionId = typeof object.id === "string" ? object.id : "";
    const customerId = typeof object.customer === "string" ? object.customer : null;
    if (!subscriptionId) return;
    const rows = await sql<{ user_id: string }>(
      "select user_id from subscriptions where stripe_subscription_id = $1 or stripe_customer_id = $2",
      [subscriptionId, customerId],
    );
    const userId = rows[0]?.user_id;
    if (userId) await applySubscription(userId, subscriptionId, customerId);
  }
}
