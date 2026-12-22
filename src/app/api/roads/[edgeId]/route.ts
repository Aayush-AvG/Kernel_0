import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recomputeIncidentPlan } from "@/lib/evacuation/recompute";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ edgeId: string }> }) {
  try {
    const { edgeId } = await params;
    const incidentId = request.nextUrl.searchParams.get("incidentId");
    const body = await request.json();
    if (!incidentId) return NextResponse.json({ error: "An incident ID is required." }, { status: 400 });
    if (typeof body.isClosed !== "boolean") return NextResponse.json({ error: "isClosed must be a boolean." }, { status: 400 });

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;
      const incident = await tx.incident.findUnique({ where: { id: incidentId }, select: { status: true } });
      if (!incident) return { error: "Incident not found.", status: 404 } as const;
      if (incident.status === "RESOLVED") return { error: "Resolved incidents cannot be modified.", status: 409 } as const;
      const existing = await tx.roadEdge.findFirst({ where: { id: edgeId, incidentId }, include: { fromNode: true, toNode: true } });
      if (!existing) return { error: "Road segment not found in this incident.", status: 404 } as const;
      const edge = await tx.roadEdge.update({ where: { id: edgeId }, data: { isClosed: body.isClosed }, include: { fromNode: true, toNode: true } });
      await tx.auditEvent.create({
        data: {
          incidentId,
          action: body.isClosed ? "ROAD_CLOSED" : "ROAD_REOPENED",
          summary: `${edge.fromNode.name} → ${edge.toNode.name} was ${body.isClosed ? "closed" : "reopened"}.`,
          metadata: { edgeId, isClosed: body.isClosed, travelMinutes: edge.travelMinutes, distanceMeters: edge.distanceMeters },
        },
      });
      return { edge } as const;
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

    try {
      const plan = await recomputeIncidentPlan(incidentId);
      return NextResponse.json({ ...result.edge, plan });
    } catch (error) {
      console.error("[ROAD_REPLAN]", error);
      return NextResponse.json({ ...result.edge, replanWarning: true, message: "Road status was saved, but replanning failed. Retry the incident plan." });
    }
  } catch (error) {
    console.error("[ROAD_PATCH]", error);
    return NextResponse.json({ error: "Unable to update road status." }, { status: 500 });
  }
}
