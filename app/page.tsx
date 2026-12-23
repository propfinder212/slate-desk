import { Suspense } from "react";
import { Board } from "@/components/Board";

export default function Page() {
  return (
    <Suspense fallback={<p className="pad">Loading the slate…</p>}>
      <Board />
    </Suspense>
  );
}
