import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteStoredObject } from "@/lib/storage/neon-object-storage";

type RouteContext = { params: Promise<{ reportId: string }> };

export async function PATCH(request: NextRequest, context: RouteContext) {
  try {
    const { reportId } = await context.params;
    const incidentId = request.nextUrl.searchParams.get("incidentId");
    const body = await request.json();
    if (!incidentId) return NextResponse.json({ error: "An incident ID is required." }, { status: 400 });
    if (typeof body.reviewed !== "boolean") return NextResponse.json({ error: "A valid reviewed value is required." }, { status: 400 });

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.incidentReport.findFirst({ where: { id: reportId, incidentId }, select: { id: true, filename: true, reviewed: true } });
      if (!existing) return { error: "Document not found in this incident.", status: 404 } as const;
      const incident = await tx.incident.findUnique({ where: { id: incidentId }, select: { status: true } });
      if (incident?.status === "RESOLVED") return { error: "Resolved incident records are read-only.", status: 409 } as const;
      if (existing.reviewed === body.reviewed) return { report: existing } as const;
      const report = await tx.incidentReport.update({ where: { id: reportId }, data: { reviewed: body.reviewed } });
      await tx.auditEvent.create({
        data: { incidentId, action: body.reviewed ? "INCIDENT_DOCUMENT_REVIEWED" : "INCIDENT_DOCUMENT_REOPENED", summary: body.reviewed ? `Document "${existing.filename}" was marked as reviewed.` : `Document "${existing.filename}" was reopened for review.`, metadata: { reportId } },
      });
      return { report } as const;
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json(result);
  } catch (error) {
    console.error("[INCIDENT_REPORT_PATCH]", error);
    return NextResponse.json({ error: "Unable to update document review status." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const { reportId } = await context.params;
    const incidentId = request.nextUrl.searchParams.get("incidentId");
    if (!incidentId) return NextResponse.json({ error: "An incident ID is required." }, { status: 400 });
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.incidentReport.findFirst({ where: { id: reportId, incidentId }, select: { id: true, filename: true, storageKey: true } });
      if (!existing) return { error: "Document not found in this incident.", status: 404 } as const;
      const incident = await tx.incident.findUnique({ where: { id: incidentId }, select: { status: true } });
      if (incident?.status === "RESOLVED") return { error: "Resolved incident records are read-only.", status: 409 } as const;
      await tx.incidentReport.delete({ where: { id: reportId } });
      await tx.auditEvent.create({ data: { incidentId, action: "INCIDENT_DOCUMENT_DELETED", summary: `Document "${existing.filename}" was deleted.`, metadata: { reportId } } });
      return { report: existing } as const;
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    let storageCleanupWarning = false;
    if (result.report.storageKey) {
      try {
        await deleteStoredObject(result.report.storageKey);
      } catch (cleanupError) {
        storageCleanupWarning = true;
        console.error("[INCIDENT_REPORT_OBJECT_DELETE]", cleanupError);
      }
    }
    return NextResponse.json({ success: true, storageCleanupWarning });
  } catch (error) {
    console.error("[INCIDENT_REPORT_DELETE]", error);
    return NextResponse.json({ error: "Unable to delete document." }, { status: 500 });
  }
}
