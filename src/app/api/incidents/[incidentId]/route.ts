import { after, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { deleteStoredObject } from "@/lib/storage/neon-object-storage";
import { initializeIncidentGeography } from "@/lib/geography/initialize-incident";

type RouteContext = { params: Promise<{ incidentId: string }> };

const updateSchema = z.object({
  title: z.string().trim().min(3).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  severity: z.number().int().min(1).max(5).optional(),
  status: z.enum(["ACTIVE", "CONTAINED", "RESOLVED"]).optional(),
  countryCode: z.string().trim().regex(/^[a-z]{2}$/i).nullable().optional(),
  countryName: z.string().trim().max(100).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  region: z.string().trim().max(120).nullable().optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
}).strict().refine((data) => Object.keys(data).length > 0, {
  message: "At least one incident field must be updated.",
}).refine((data) => (data.latitude === undefined) === (data.longitude === undefined), {
  message: "Latitude and longitude must be updated together.",
});

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { incidentId } = await context.params;
    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      include: { _count: { select: { requests: true, shelters: true, reports: true, fieldReports: true, nodes: true, edges: true } } },
    });
    if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
    return NextResponse.json({ incident }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[INCIDENT_GET_ONE]", error);
    return NextResponse.json({ error: "Unable to retrieve incident." }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { incidentId } = await context.params;
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid incident update.", details: parsed.error.flatten() }, { status: 400 });
    }

    const changes = parsed.data;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;
      const existing = await tx.incident.findUnique({ where: { id: incidentId } });
      if (!existing) return { error: "Incident not found.", status: 404 } as const;

      const locationChanged = changes.latitude !== undefined ||
        changes.countryCode !== undefined || changes.countryName !== undefined ||
        changes.city !== undefined || changes.region !== undefined;
      const latitude = changes.latitude ?? existing.centerLatitude;
      const longitude = changes.longitude ?? existing.centerLongitude;
      const bounds = locationChanged && latitude !== null && longitude !== null
        ? (() => {
            const latDelta = 5 / 111;
            const lonDelta = Math.min(180, latDelta / Math.max(0.0001, Math.cos((latitude * Math.PI) / 180)));
            return {
              boundsSouth: Math.max(-90, latitude - latDelta),
              boundsNorth: Math.min(90, latitude + latDelta),
              boundsWest: Math.max(-180, longitude - lonDelta),
              boundsEast: Math.min(180, longitude + lonDelta),
            };
          })()
        : {};

      const data = {
        ...(changes.title !== undefined ? { title: changes.title } : {}),
        ...(changes.description !== undefined ? { description: changes.description } : {}),
        ...(changes.severity !== undefined ? { severity: changes.severity } : {}),
        ...(changes.status !== undefined ? { status: changes.status } : {}),
        ...(changes.countryCode !== undefined ? { countryCode: changes.countryCode?.toLowerCase() ?? null } : {}),
        ...(changes.countryName !== undefined ? { countryName: changes.countryName } : {}),
        ...(changes.city !== undefined ? { city: changes.city } : {}),
        ...(changes.region !== undefined ? { region: changes.region } : {}),
        ...(changes.latitude !== undefined ? { centerLatitude: changes.latitude } : {}),
        ...(changes.longitude !== undefined ? { centerLongitude: changes.longitude } : {}),
        ...bounds,
        ...(locationChanged ? { roadNetworkStatus: "PENDING" as const, facilityDiscoveryStatus: "PENDING" as const, roadNetworkError: null, facilityDiscoveryError: null } : {}),
      };

      const updated = await tx.incident.update({ where: { id: incidentId }, data });
      await tx.auditEvent.create({
        data: {
          incidentId,
          action: changes.status === "RESOLVED" ? "INCIDENT_RESOLVED" : changes.status === "CONTAINED" ? "INCIDENT_CONTAINED" : changes.status === "ACTIVE" ? "INCIDENT_REOPENED" : locationChanged ? "INCIDENT_LOCATION_UPDATED" : "INCIDENT_UPDATED",
          summary: changes.status
            ? `Incident "${updated.title}" status changed to ${changes.status.toLowerCase()}.`
            : locationChanged
              ? `Incident "${updated.title}" location and geographic context were updated.`
              : `Incident "${updated.title}" details were updated.`,
          metadata: { previous: { title: existing.title, severity: existing.severity, status: existing.status, latitude: existing.centerLatitude, longitude: existing.centerLongitude }, changes },
        },
      });
      return { incident: updated, locationChanged } as const;
    });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    if (result.locationChanged && result.incident.centerLatitude !== null && result.incident.centerLongitude !== null) {
      after(async () => {
        try { await initializeIncidentGeography(incidentId); }
        catch (error) { console.error("[INCIDENT_GEOGRAPHY_REINITIALIZATION]", error); }
      });
    }
    return NextResponse.json({ success: true, incident: result.incident, geographyRefreshQueued: result.locationChanged });
  } catch (error) {
    console.error("[INCIDENT_PATCH]", error);
    return NextResponse.json({ error: "Unable to update incident." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { incidentId } = await context.params;

    // Read the storage keys before the database cascade removes report rows.
    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: {
        id: true,
        title: true,
        _count: {
          select: {
            requests: true,
            shelters: true,
            reports: true,
            fieldReports: true,
            nodes: true,
            edges: true,
          },
        },
        reports: { select: { storageKey: true } },
      },
    });

    if (!incident) {
      return NextResponse.json({ error: "Incident not found." }, { status: 404 });
    }

    // One parent delete. PostgreSQL foreign-key cascades remove operational
    // children atomically; FieldReport uses ON DELETE SET NULL and survives.
    await prisma.incident.delete({ where: { id: incidentId } });

    // Verify the parent row is genuinely gone before returning success.
    const stillExists = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: { id: true },
    });

    if (stillExists) {
      return NextResponse.json(
        { error: "The database did not confirm incident deletion." },
        { status: 500 },
      );
    }

    const storageKeys = incident.reports.flatMap((report) =>
      report.storageKey ? [report.storageKey] : [],
    );

    // Object storage is deliberately not part of the critical response path.
    if (storageKeys.length) {
      after(async () => {
        const outcomes = await Promise.allSettled(
          storageKeys.map((key) => deleteStoredObject(key)),
        );
        const failures = outcomes.filter((outcome) => outcome.status === "rejected");
        if (failures.length) {
          console.error(
            `[INCIDENT_DELETE_STORAGE] ${failures.length} attachment cleanup(s) failed for ${incidentId}.`,
            failures,
          );
        }
      });
    }

    return NextResponse.json({
      success: true,
      incidentId,
      title: incident.title,
      deleted: {
        requests: incident._count.requests,
        shelters: incident._count.shelters,
        reports: incident._count.reports,
        roadNodes: incident._count.nodes,
        roadEdges: incident._count.edges,
        fieldReportsPreserved: incident._count.fieldReports,
      },
      storageCleanupScheduled: storageKeys.length > 0,
    });
  } catch (error) {
    console.error("[INCIDENT_DELETE]", error);
    const prismaError = error && typeof error === "object"
      ? error as { code?: string; message?: string; meta?: unknown }
      : null;
    const details = process.env.NODE_ENV !== "production"
      ? [prismaError?.code, prismaError?.message, prismaError?.meta ? JSON.stringify(prismaError.meta) : ""]
          .filter(Boolean).join(" | ")
      : undefined;

    return NextResponse.json({
      error: prismaError?.code === "P2003"
        ? "A related database record still blocks deletion. Apply the incident cascade migration and regenerate Prisma Client."
        : "Unable to permanently delete incident and its operational records.",
      ...(prismaError?.code ? { code: prismaError.code } : {}),
      ...(details ? { details } : {}),
    }, { status: prismaError?.code === "P2003" ? 409 : 500 });
  }
}
