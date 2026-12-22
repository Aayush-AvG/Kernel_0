import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ reportId: string }> };

const updateSchema = z.object({
  title: z.string().trim().min(4).max(140).optional(),
  reportType: z.enum([
    "FLOODING", "EARTHQUAKE", "LANDSLIDE", "FIRE", "SEVERE_WEATHER",
    "INFRASTRUCTURE_FAILURE", "HAZARDOUS_MATERIAL", "OTHER",
  ]).optional(),
  description: z.string().trim().min(20).max(10000).optional(),
  locationText: z.string().trim().min(2).max(240).optional(),
  latitude: z.number().finite().min(-90).max(90).optional(),
  longitude: z.number().finite().min(-180).max(180).optional(),
  severity: z.number().int().min(1).max(5).optional(),
  status: z.enum(["PENDING", "VERIFIED", "REJECTED"]).optional(),
  reviewNotes: z.string().trim().max(2000).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: "Provide at least one field to update.",
});

export async function GET(_request: Request, context: Context) {
  try {
    const { reportId } = await context.params;
    const report = await prisma.fieldReport.findUnique({
      where: { id: reportId },
      include: {
        incident: { select: { id: true, title: true, status: true } },
        events: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!report) return NextResponse.json({ error: "Report not found." }, { status: 404 });
    return NextResponse.json({ report }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[FIELD_REPORT_GET]", error);
    return NextResponse.json({ error: "Unable to retrieve report." }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: Context) {
  try {
    const { reportId } = await context.params;
    const parsed = updateSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid report update.", details: parsed.error.flatten() }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${reportId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;
      const existing = await tx.fieldReport.findUnique({ where: { id: reportId } });
      if (!existing) return { error: "Report not found.", status: 404 } as const;
      if (existing.incidentId) {
        const incident = await tx.incident.findUnique({ where: { id: existing.incidentId }, select: { status: true } });
        if (incident?.status === "RESOLVED") {
          return { error: "Reports linked to resolved incidents are read-only.", status: 409 } as const;
        }
      }

      const changes = parsed.data;
      const status = changes.status;
      const updated = await tx.fieldReport.update({
        where: { id: reportId },
        data: {
          ...changes,
          ...(status ? { reviewedAt: status === "PENDING" ? null : new Date() } : {}),
        },
      });

      await tx.fieldReportEvent.create({
        data: {
          reportId,
          action: status ? `STATUS_${status}` : "UPDATED",
          summary: status
            ? `Report status changed to ${status.toLowerCase()}.`
            : "Report details or review notes were updated.",
          metadata: { changes },
        },
      });

      if (existing.incidentId) {
        await tx.auditEvent.create({
          data: {
            incidentId: existing.incidentId,
            action: status ? `FIELD_REPORT_${status}` : "FIELD_REPORT_UPDATED",
            summary: `Field report "${updated.title}" was updated.`,
            metadata: { reportId, changes },
          },
        });
      }

      return { report: updated } as const;
    });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, report: result.report });
  } catch (error) {
    console.error("[FIELD_REPORT_PATCH]", error);
    return NextResponse.json({ error: "Unable to update field report." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: Context) {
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
      if (report.incidentId) {
        await tx.auditEvent.create({
          data: {
            incidentId: report.incidentId,
            action: "FIELD_REPORT_DELETED",
            summary: `Field report "${report.title}" was deleted.`,
            metadata: { reportId },
          },
        });
      }
      await tx.fieldReport.delete({ where: { id: reportId } });
      return { success: true } as const;
    });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[FIELD_REPORT_DELETE]", error);
    return NextResponse.json({ error: "Unable to delete field report." }, { status: 500 });
  }
}
