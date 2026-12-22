import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { objectStorageReady, storeIncidentReport, getIncidentReportUrl } from "@/lib/storage/neon-object-storage";

const MAX_FILE_SIZE = 1_000_000;
const ALLOWED_EXTENSIONS = new Set([".txt", ".md", ".csv"]);

function safeFilename(value: string) {
  return value.trim().replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 160) || "report.txt";
}

export async function GET(request: NextRequest) {
  try {
    const incidentId = request.nextUrl.searchParams.get("incidentId");
    if (!incidentId) return NextResponse.json({ error: "An incident ID is required." }, { status: 400 });
    const incident = await prisma.incident.findUnique({ where: { id: incidentId }, select: { id: true, title: true } });
    if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
    const reports = await prisma.incidentReport.findMany({
      where: { incidentId }, orderBy: { createdAt: "desc" },
      select: { id: true, filename: true, extractedText: true, storageKey: true, contentType: true, sizeBytes: true, reviewed: true, createdAt: true },
    });
    const hydrated = await Promise.all(reports.map(async (report) => ({
      ...report,
      downloadUrl: report.storageKey ? await getIncidentReportUrl(report.storageKey) : null,
    })));
    return NextResponse.json({ incident, reports: hydrated, storageEnabled: objectStorageReady, lastUpdated: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[INCIDENT_REPORTS_GET]", error);
    return NextResponse.json({ error: "Unable to retrieve documents." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  let uploadedKey: string | null = null;
  try {
    const form = await request.formData();
    const incidentId = String(form.get("incidentId") ?? "").trim();
    const file = form.get("file");
    if (!incidentId) return NextResponse.json({ error: "An incident ID is required." }, { status: 400 });
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a supported document." }, { status: 400 });
    if (!file.name || file.name.length > 255) return NextResponse.json({ error: "A valid filename is required." }, { status: 400 });
    if (file.size <= 0 || file.size > MAX_FILE_SIZE) return NextResponse.json({ error: "Documents must be between 1 byte and 1 MB." }, { status: 413 });

    const filename = safeFilename(file.name);
    const extension = filename.slice(filename.lastIndexOf(".")).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(extension)) return NextResponse.json({ error: "Only TXT, Markdown and CSV documents are supported." }, { status: 415 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const extractedText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (!extractedText.trim()) return NextResponse.json({ error: "The document contains no readable text." }, { status: 400 });

    const incident = await prisma.incident.findUnique({ where: { id: incidentId }, select: { id: true, status: true } });
    if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
    if (incident.status === "RESOLVED") return NextResponse.json({ error: "Resolved incidents cannot receive new reports." }, { status: 409 });

    const contentType = file.type || (extension === ".csv" ? "text/csv" : "text/plain; charset=utf-8");
    if (objectStorageReady) {
      uploadedKey = `incidents/${incidentId}/reports/${randomUUID()}-${filename}`;
      await storeIncidentReport(uploadedKey, bytes, contentType);
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;
      const currentIncident = await tx.incident.findUnique({ where: { id: incidentId }, select: { status: true } });
      if (!currentIncident) return { error: "Incident not found.", status: 404 } as const;
      if (currentIncident.status === "RESOLVED") return { error: "Resolved incidents cannot receive new reports.", status: 409 } as const;

      const report = await tx.incidentReport.create({
        data: { incidentId, filename, extractedText, storageKey: uploadedKey, contentType, sizeBytes: file.size },
      });
      await tx.auditEvent.create({
        data: {
          incidentId,
          action: "INCIDENT_DOCUMENT_UPLOADED",
          summary: `Document "${filename}" was added.`,
          metadata: { reportId: report.id, filename, sizeBytes: file.size, storedInObjectStorage: Boolean(uploadedKey) },
        },
      });
      return { report } as const;
    });

    if ("error" in result) {
      if (uploadedKey) {
        try { await (await import("@/lib/storage/neon-object-storage")).deleteStoredObject(uploadedKey); } catch (cleanupError) { console.error("[REPORT_UPLOAD_CLEANUP]", cleanupError); }
        uploadedKey = null;
      }
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ success: true, report: result.report, storageEnabled: objectStorageReady, storedOriginal: Boolean(uploadedKey) }, { status: 201 });
  } catch (error) {
    if (uploadedKey) {
      try {
        const { deleteStoredObject } = await import("@/lib/storage/neon-object-storage");
        await deleteStoredObject(uploadedKey);
      } catch (cleanupError) {
        console.error("[REPORT_UPLOAD_CLEANUP]", cleanupError);
      }
    }
    console.error("[INCIDENT_REPORTS_POST]", error);
    return NextResponse.json({ error: "Unable to save the document." }, { status: 500 });
  }
}
