import { currentAccount } from "@/lib/accounts";
import { appOrigin, sameOriginWrite } from "@/lib/guards";
import { createCheckout, createPortal, customerIdFor, stripeConfigured } from "@/lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!sameOriginWrite(request)) return Response.json({ error: "This request was refused." }, { status: 403 });
  const account = await currentAccount(request);
  if (!account) return Response.json({ error: "Sign in before starting checkout." }, { status: 401 });
  if (!stripeConfigured()) {
    return Response.json(
      { error: "Pro checkout is not open yet. Stripe keys are not saved. Join the waitlist on the pricing page." },
      { status: 503 },
    );
  }
  const origin = appOrigin(request);
  if (!origin) return Response.json({ error: "Checkout needs to start from this site." }, { status: 400 });
  try {
    const url = await createCheckout(account.id, account.email, origin);
    return Response.json({ url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Checkout could not be started.";
    return Response.json({ error: message }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  if (!sameOriginWrite(request)) return Response.json({ error: "This request was refused." }, { status: 403 });
  const account = await currentAccount(request);
  if (!account) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!stripeConfigured()) return Response.json({ error: "Billing is not configured yet." }, { status: 503 });
  const origin = appOrigin(request);
  if (!origin) return Response.json({ error: "Billing needs to start from this site." }, { status: 400 });
  const customerId = await customerIdFor(account.id);
  if (!customerId) return Response.json({ error: "No Stripe customer is stored for this account yet." }, { status: 404 });
  try {
    const url = await createPortal(customerId, origin);
    return Response.json({ url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The billing portal could not be opened.";
    return Response.json({ error: message }, { status: 502 });
  }
}
