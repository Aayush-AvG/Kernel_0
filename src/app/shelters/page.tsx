import { connection } from "next/server";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import AppShell from "@/components/app-shell";
import PublicShelterFinder from "@/components/shelters/public-shelter-finder";
import ShelterOperations from "@/components/shelters/shelter-operations";
import { prisma } from "@/lib/prisma";

type SheltersPageProps = {
  searchParams: Promise<{ incidentId?: string }>;
};

async function SheltersContent({ searchParams }: SheltersPageProps) {
  await connection();
  const { incidentId } = await searchParams;
  const incident = incidentId
    ? await prisma.incident.findUnique({ where: { id: incidentId }, select: { id: true, title: true } })
    : null;
  if (incidentId && !incident) notFound();

  return (
    <AppShell incidentName={incident?.title ?? null} incidentId={incident?.id ?? null}>
      <div className="k0-page space-y-8">
        <PublicShelterFinder />
        {incident && <div className="border-t border-(--line) pt-8"><ShelterOperations incidentId={incident.id} /></div>}
      </div>
    </AppShell>
  );
}

function SheltersFallback() {
  return (
    <AppShell>
      <div className="k0-page space-y-5" aria-busy="true">
        <div className="h-9 w-72 max-w-full animate-pulse rounded bg-(--surface-muted)" />
        <div className="h-40 animate-pulse rounded-xl border border-(--line) bg-(--surface)" />
        <div className="h-72 animate-pulse rounded-xl border border-(--line) bg-(--surface)" />
      </div>
    </AppShell>
  );
}

export default function SheltersPage(props: SheltersPageProps) {
  return <Suspense fallback={<SheltersFallback />}><SheltersContent searchParams={props.searchParams} /></Suspense>;
}
