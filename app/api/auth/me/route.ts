import { currentAccount } from "@/lib/accounts";
import { paywallEnabled } from "@/lib/entitlement";
import { stripeConfigured } from "@/lib/stripe";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const account = await currentAccount(request);
  return Response.json({
    account,
    stripe: stripeConfigured(),
    paywall: paywallEnabled(),
  });
}
