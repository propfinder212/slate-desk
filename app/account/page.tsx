import Link from "next/link";
import { Suspense } from "react";
import { AccountBox } from "@/components/AccountBox";

export default function AccountPage() {
  return (
    <main className="shell">
      <p><Link href="/">← Slate</Link> · <Link href="/pricing">Pricing</Link></p>
      <h1>Account</h1>
      <Suspense fallback={<p className="pad">Loading account…</p>}>
        <AccountBox />
      </Suspense>
    </main>
  );
}
