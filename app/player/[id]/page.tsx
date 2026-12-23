import { Suspense } from "react";
import { PlayerResearch } from "@/components/PlayerResearch";

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,12}$/.test(id)) return <p className="pad">That player link is not valid.</p>;
  return (
    <Suspense fallback={<p className="pad">Loading player…</p>}>
      <PlayerResearch id={id} />
    </Suspense>
  );
}
