import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recomputeIncidentPlan } from "@/lib/evacuation/recompute";

type RouteContext = { params: Promise<{ shelterId: string }> };

const updateShelterSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  facilityType: z.string().trim().min(2).max(80).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  capacity: z.number().int().positive().max(100000).optional(),
  isAvailable: z.boolean().optional(),
  isVerified: z.boolean().optional(),
}).strict().refine((data) => Object.keys(data).length > 0, { message: "At least one field must be provided." });

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { shelterId } = await context.params;
    const parsed = updateShelterSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid shelter update.", details: parsed.error.flatten() }, { status: 400 });

    const snapshot = await prisma.shelter.findUnique({ where: { id: shelterId }, select: { incidentId: true } });
    if (!snapshot) return NextResponse.json({ error: "Shelter not found." }, { status: 404 });

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${snapshot.incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;
      const existing = await tx.shelter.findFirst({ where: { id: shelterId, incidentId: snapshot.incidentId }, select: { id: true, incidentId: true, name: true, capacity: true, occupied: true, isVerified: true } });
      if (!existing) return { error: "Shelter not found.", status: 404 } as const;
      const incident = await tx.incident.findUnique({ where: { id: existing.incidentId }, select: { status: true } });
      if (incident?.status === "RESOLVED") return { error: "Resolved incidents cannot be modified.", status: 409 } as const;

      const nextCapacity = parsed.data.capacity ?? existing.capacity;
      if (nextCapacity < existing.occupied) return { error: `Capacity cannot be lower than current occupancy (${existing.occupied}).`, status: 409 } as const;
      const nextVerified = parsed.data.isVerified ?? existing.isVerified;
      if (parsed.data.isAvailable === true && !nextVerified) return { error: "An unverified facility cannot be activated. Verify it first.", status: 409 } as const;

      const changes = { ...parsed.data, ...(parsed.data.isVerified === false ? { isAvailable: false } : {}) };
      const shelter = await tx.shelter.update({ where: { id: shelterId }, data: changes });
      await tx.auditEvent.create({ data: { incidentId: existing.incidentId, action: "SHELTER_UPDATED", summary: `Shelter "${shelter.name}" details were updated.`, metadata: { shelterId, changes } } });
      return { shelter, incidentId: existing.incidentId } as const;
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });

    try {
      const plan = await recomputeIncidentPlan(result.incidentId);
      return NextResponse.json({ success: true, shelter: result.shelter, plan });
    } catch (error) {
      console.error("[SHELTER_REPLAN]", error);
      return NextResponse.json({ success: true, shelter: result.shelter, replanWarning: true, message: "Shelter changes were saved, but the evacuation plan could not be recalculated. Retry the plan." });
    }
  } catch (error) {
    console.error("[SHELTER_PATCH]", error);
    return NextResponse.json({ error: "Unable to update shelter." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { shelterId } = await context.params;
    const snapshot = await prisma.shelter.findUnique({ where: { id: shelterId }, select: { incidentId: true } });
    if (!snapshot) return NextResponse.json({ error: "Shelter not found." }, { status: 404 });

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${snapshot.incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;
      const shelter = await tx.shelter.findFirst({ where: { id: shelterId, incidentId: snapshot.incidentId }, select: { id: true, incidentId: true, name: true, _count: { select: { assignments: true } } } });
      if (!shelter) return { error: "Shelter not found.", status: 404 } as const;
      const incident = await tx.incident.findUnique({ where: { id: shelter.incidentId }, select: { status: true } });
      if (incident?.status === "RESOLVED") return { error: "Resolved incidents cannot be modified.", status: 409 } as const;
      if (shelter._count.assignments > 0) return { error: "This shelter has assignment history. Mark it unavailable instead of deleting it, so operational history remains intact.", status: 409 } as const;
      await tx.shelter.delete({ where: { id: shelterId } });
      await tx.auditEvent.create({ data: { incidentId: shelter.incidentId, action: "SHELTER_DELETED", summary: `Shelter "${shelter.name}" was removed.`, metadata: { shelterId } } });
      return { incidentId: shelter.incidentId } as const;
    });
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    try {
      const plan = await recomputeIncidentPlan(result.incidentId);
      return NextResponse.json({ success: true, plan });
    } catch (error) {
      console.error("[SHELTER_DELETE_REPLAN]", error);
      return NextResponse.json({ success: true, replanWarning: true });
    }
  } catch (error) {
    console.error("[SHELTER_DELETE]", error);
    return NextResponse.json({ error: "Unable to delete shelter." }, { status: 500 });
  }
}
