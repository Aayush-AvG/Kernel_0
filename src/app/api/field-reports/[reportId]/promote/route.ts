import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { initializeIncidentGeography } from "@/lib/geography/initialize-incident";

type Context = { params: Promise<{ reportId: string }> };

export async function POST(_request: Request, context: Context) {
  try {
    const { reportId } = await context.params;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${reportId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;
      const report = await tx.fieldReport.findUnique({ where: { id: reportId } });
      if (!report) return { error: "Report not found.", status: 404 } as const;
      if (report.incidentId) return { error: "This report is already linked to an incident.", status: 409 } as const;
      if (report.status !== "VERIFIED") return { error: "Verify the report before creating an operational incident.", status: 409 } as const;

      const latitudeDelta = 5 / 111;
      const longitudeDelta = Math.min(180, latitudeDelta / Math.max(0.0001, Math.cos((report.latitude * Math.PI) / 180)));
      const bounds = {
        boundsSouth: Math.max(-90, report.latitude - latitudeDelta),
        boundsNorth: Math.min(90, report.latitude + latitudeDelta),
        boundsWest: Math.max(-180, report.longitude - longitudeDelta),
        boundsEast: Math.min(180, report.longitude + longitudeDelta),
      };

      const incident = await tx.incident.create({
        data: {
          title: report.title,
          description: report.description,
          severity: report.severity,
          status: "ACTIVE",
          countryCode: report.countryCode,
          countryName: report.countryName,
          region: report.region,
          city: report.city,
          centerLatitude: report.latitude,
          centerLongitude: report.longitude,
          ...bounds,
          roadNetworkStatus: "PENDING",
          facilityDiscoveryStatus: "PENDING",
        },
      });

      await tx.fieldReport.update({ where: { id: reportId }, data: { incidentId: incident.id } });
      await tx.fieldReportEvent.create({
        data: {
          reportId,
          action: "PROMOTED_TO_INCIDENT",
          summary: `Report promoted to incident ${incident.id}.`,
          metadata: { incidentId: incident.id },
        },
      });
      await tx.auditEvent.create({
        data: {
          incidentId: incident.id,
          action: "INCIDENT_CREATED_FROM_REPORT",
          summary: `Incident created from verified field report "${report.title}".`,
          metadata: { reportId, reportType: report.reportType },
        },
      });

      return { incident } as const;
    });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

    after(async () => {
      try {
        await initializeIncidentGeography(result.incident.id);
      } catch (error) {
        console.error("[FIELD_REPORT_INCIDENT_INITIALIZATION]", error);
      }
    });

    return NextResponse.json({ success: true, incident: result.incident }, { status: 201 });
  } catch (error) {
    console.error("[FIELD_REPORT_PROMOTE]", error);
    return NextResponse.json({ error: "Unable to create incident from this report." }, { status: 500 });
  }
}
