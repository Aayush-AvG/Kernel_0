
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recomputeIncidentPlan } from "@/lib/evacuation/recompute";

const createShelterSchema = z.object({
  incidentId: z.string().min(1),
  name: z.string().trim().min(2).max(120),
  facilityType: z.string().trim().min(2).max(80).default("Shelter"),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  capacity: z.number().int().positive().max(100000),
  isAvailable: z.boolean().default(true),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const incidentId =
      request.nextUrl.searchParams.get("incidentId");

    if (!incidentId) {
      return NextResponse.json(
        { error: "An incident ID is required." },
        { status: 400 },
      );
    }

    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: {
        id: true,
        title: true,
      },
    });

    if (!incident) {
      return NextResponse.json(
        { error: "Incident not found." },
        { status: 404 },
      );
    }

    const shelters = await prisma.shelter.findMany({
      where: { incidentId },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        facilityType: true,
        latitude: true,
        longitude: true,
        capacity: true,
        occupied: true,
        isAvailable: true,
        source: true,
        sourceRef: true,
        isVerified: true,
        _count: {
          select: {
            assignments: true,
          },
        },
      },
    });

    return NextResponse.json(
      {
        incident,
        shelters: shelters.map((shelter) => ({
          ...shelter,
          available: Math.max(
            0,
            shelter.capacity - shelter.occupied,
          ),
          occupancyRate:
            shelter.capacity > 0
              ? Math.round(
                  (shelter.occupied / shelter.capacity) * 100,
                )
              : 0,
          assignmentCount: shelter._count.assignments,
        })),
        lastUpdated: new Date().toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("[SHELTERS_GET]", error);

    return NextResponse.json(
      { error: "Unable to retrieve shelters." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const parsed = createShelterSchema.safeParse(
      await request.json(),
    );

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid shelter details.",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const { incidentId, ...data } = parsed.data;

    const result = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;

        const incident = await tx.incident.findUnique({
          where: { id: incidentId },
          select: { status: true },
        });

        if (!incident) {
          return {
            error: "Incident not found.",
            status: 404,
          } as const;
        }

        if (incident.status === "RESOLVED") {
          return {
            error: "Resolved incidents cannot be modified.",
            status: 409,
          } as const;
        }

        const shelter = await tx.shelter.create({
          data: {
            ...data,
            incidentId,
            occupied: 0,
            source: "MANUAL",
            sourceRef: null,
            isVerified: true,
          },
        });

        await tx.auditEvent.create({
          data: {
            incidentId,
            action: "SHELTER_CREATED",
            summary:
              `Manually registered shelter "${shelter.name}" ` +
              `with capacity for ${shelter.capacity} people.`,
            metadata: {
              shelterId: shelter.id,
            },
          },
        });

        return {
          shelter,
        } as const;
      },
    );

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }

    try {
      const plan = await recomputeIncidentPlan(incidentId);

      return NextResponse.json(
        {
          success: true,
          shelter: result.shelter,
          plan,
        },
        { status: 201 },
      );
    } catch (planError) {
      console.error(
        "[SHELTERS_CREATE_REPLAN]",
        planError,
      );

      return NextResponse.json(
        {
          success: true,
          shelter: result.shelter,
          replanWarning: true,
          message:
            "Shelter was created, but the evacuation plan could not be recalculated. Retry the incident plan.",
        },
        { status: 201 },
      );
    }
  } catch (error) {
    console.error("[SHELTERS_POST]", error);

    return NextResponse.json(
      { error: "Unable to create shelter." },
      { status: 500 },
    );
  }
}
