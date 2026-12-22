import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recomputeIncidentPlan } from "@/lib/evacuation/recompute";

type Context = { params: Promise<{ reportId: string }> };

const createRequestSchema = z.object({
  incidentId: z.string().trim().min(1),
  originNodeId: z.string().trim().min(1),
  people: z.number().int().min(1).max(100000),
  priority: z.number().int().min(1).max(5),
}).strict();

export async function POST(request: Request, context: Context) {
  try {
    const { reportId } = await context.params;
    const parsed = createRequestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Choose an incident, a mapped origin, a valid group size and a priority." }, { status: 400 });
    }

    const input = parsed.data;
    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${input.incidentId}))`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${reportId}))`;

      const report = await tx.fieldReport.findUnique({
        where: { id: reportId },
        select: { id: true, title: true, status: true, incidentId: true },
      });
      if (!report) return { error: "Field report not found.", status: 404 } as const;
      if (report.status !== "VERIFIED") return { error: "Verify the field report before creating an evacuation request.", status: 409 } as const;
      const priorConversion = await tx.fieldReportEvent.findFirst({
        where: { reportId, action: "CONVERTED_TO_EVACUATION_REQUEST" },
        select: { id: true },
      });
      if (priorConversion) return { error: "This field report has already been converted into an evacuation request.", status: 409 } as const;
      if (report.incidentId && report.incidentId !== input.incidentId) {
        return { error: "This report is already linked to a different incident.", status: 409 } as const;
      }

      const incident = await tx.incident.findUnique({
        where: { id: input.incidentId },
        select: { id: true, title: true, status: true },
      });
      if (!incident) return { error: "Incident not found.", status: 404 } as const;
      if (incident.status === "RESOLVED") return { error: "Requests cannot be created for a resolved incident.", status: 409 } as const;

      const origin = await tx.roadNode.findFirst({
        where: { id: input.originNodeId, incidentId: input.incidentId },
        select: { id: true, name: true, latitude: true, longitude: true },
      });
      if (!origin) return { error: "The selected origin is not part of this incident's road network.", status: 400 } as const;

      const evacuationRequest = await tx.evacuationRequest.create({
        data: {
          incidentId: input.incidentId,
          originNodeId: input.originNodeId,
          people: input.people,
          priority: input.priority,
          status: "PENDING",
        },
        select: {
          id: true,
          people: true,
          priority: true,
          status: true,
          originNode: { select: { id: true, name: true, latitude: true, longitude: true } },
        },
      });

      if (!report.incidentId) {
        await tx.fieldReport.update({ where: { id: reportId }, data: { incidentId: input.incidentId } });
      }
      await tx.fieldReportEvent.create({
        data: {
          reportId,
          action: "CONVERTED_TO_EVACUATION_REQUEST",
          summary: `Verified report converted to an evacuation request for ${input.people} people at ${origin.name}.`,
          metadata: { incidentId: input.incidentId, requestId: evacuationRequest.id, originNodeId: origin.id, people: input.people, priority: input.priority },
        },
      });
      await tx.auditEvent.create({
        data: {
          incidentId: input.incidentId,
          action: "EVACUATION_REQUEST_CREATED_FROM_REPORT",
          summary: `Evacuation request created from verified field report "${report.title}".`,
          metadata: { reportId, requestId: evacuationRequest.id, originNodeId: origin.id, people: input.people, priority: input.priority },
        },
      });

      return { incident, request: evacuationRequest } as const;
    });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

    try {
      const plan = await recomputeIncidentPlan(input.incidentId);
      return NextResponse.json({ success: true, incident: result.incident, request: result.request, plan }, { status: 201 });
    } catch (error) {
      console.error("[FIELD_REPORT_REQUEST_REPLAN]", error);
      return NextResponse.json({ success: true, incident: result.incident, request: result.request, replanWarning: true, message: "The request was saved, but the evacuation plan could not be recalculated. Retry the incident plan." }, { status: 201 });
    }
  } catch (error) {
    console.error("[FIELD_REPORT_CREATE_REQUEST]", error);
    return NextResponse.json({ error: "Unable to create an evacuation request from this report." }, { status: 500 });
  }
}
