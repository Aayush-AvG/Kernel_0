import AppShell from "@/components/app-shell";
import DoomsdayArrival from "@/components/brand/doomsday-arrival";
import IncidentRegistry from "@/components/incidents/incident-registry";
import { prisma } from "@/lib/prisma";
import { connection } from "next/server";

export const metadata = { title: "Incident registry" };

export default async function HomePage() {
  await connection();

  const records = await prisma.incident.findMany({
    orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
    take: 200,
    select: {
      id: true,
      title: true,
      description: true,
      severity: true,
      status: true,
      countryCode: true,
      countryName: true,
      region: true,
      city: true,
      centerLatitude: true,
      centerLongitude: true,
      createdAt: true,
      updatedAt: true,
      _count: {
        select: {
          requests: true,
          shelters: true,
          reports: true,
          fieldReports: true,
        },
      },
    },
  });

  const ids = records.map((item) => item.id);

  const totals = ids.length
    ? await prisma.evacuationRequest.groupBy({
        by: ["incidentId"],
        where: { incidentId: { in: ids } },
        _sum: { people: true },
      })
    : [];

  const peopleByIncident = new Map(
    totals.map((item) => [item.incidentId, item._sum.people ?? 0]),
  );

  const incidents = records.map((incident) => ({
    id: incident.id,
    title: incident.title,
    description: incident.description,
    severity: incident.severity,
    status: incident.status,
    countryCode: incident.countryCode,
    countryName: incident.countryName,
    region: incident.region,
    city: incident.city,
    centerLatitude: incident.centerLatitude,
    centerLongitude: incident.centerLongitude,
    createdAt: incident.createdAt.toISOString(),
    updatedAt: incident.updatedAt.toISOString(),
    counts: {
      requests: incident._count.requests,
      people: peopleByIncident.get(incident.id) ?? 0,
      shelters: incident._count.shelters,
      reports: incident._count.reports + incident._count.fieldReports,
    },
  }));

  return (
    <DoomsdayArrival>
      <AppShell>
        <div className="k0-page">
          <IncidentRegistry incidents={incidents} />
        </div>
      </AppShell>
    </DoomsdayArrival>
  );
}