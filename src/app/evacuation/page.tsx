import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import AppShell from "@/components/app-shell";
import EvacuationOperations from "@/components/evacuation/evacuation-operations";
import { prisma } from "@/lib/prisma";

type PageProps = {
  searchParams: Promise<{ incidentId?: string }>;
};

export default async function EvacuationPage({
  searchParams,
}: PageProps) {
  await connection();
  const { incidentId } = await searchParams;

  if (!incidentId) {
    redirect("/");
  }

  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: {
      id: true,
      title: true,
    },
  });

  if (!incident) {
    notFound();
  }

  return (
    <AppShell
      incidentName={incident.title}
      incidentId={incident.id}
    >
      <div className="k0-page">
        <EvacuationOperations incidentId={incident.id} />
      </div>
    </AppShell>
  );
}