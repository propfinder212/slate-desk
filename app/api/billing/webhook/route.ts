import { applyWebhook, verifyStripeSignature } from "@/lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
  if (!secret) return Response.json({ error: "Stripe webhooks are not configured." }, { status: 503 });
  const payload = await request.text();
  if (payload.length > 200_000) return Response.json({ error: "Payload is too large." }, { status: 413 });
  if (!verifyStripeSignature(payload, request.headers.get("stripe-signature"), secret)) {
    return Response.json({ error: "Signature did not match." }, { status: 400 });
  }
  let event: { type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(payload);
  } catch {
    return Response.json({ error: "Payload is not JSON." }, { status: 400 });
  }
  await applyWebhook(event);
  return Response.json({ received: true });
}
