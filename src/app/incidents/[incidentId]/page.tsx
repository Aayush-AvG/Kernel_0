import { connection } from "next/server";

import { notFound } from "next/navigation";
import AppShell from "@/components/app-shell";
import OperationalOverview from "@/components/dashboard/operational-overview";
import PlanRecalculationControl from "@/components/evacuation/plan-recalculation-control";
import { EmergencyGuidancePanel } from "@/components/ai/emergency-guidance-card";
import { prisma } from "@/lib/prisma";

type PageProps = {
  params: Promise<{
    incidentId: string;
  }>;
};

export default async function IncidentWorkspacePage({
  params,
}: PageProps) {
  await connection();
  const { incidentId } = await params;

  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: {
      id: true,
      title: true,
      status: true,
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
      <div className="k0-page" id="overview">
        <OperationalOverview incidentId={incident.id} />
        <div className="mt-6">
          <EmergencyGuidancePanel incidentId={incident.id} />
        </div>

        {incident.status !== "RESOLVED" && (
          <div className="mt-6">
            <PlanRecalculationControl
              incidentId={incident.id}
            />
          </div>
        )}
      </div>
    </AppShell>
  );
}
