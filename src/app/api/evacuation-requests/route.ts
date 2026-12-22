import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { recomputeIncidentPlan } from "@/lib/evacuation/recompute";
import { z } from "zod";
import { createEvacuationGuidance } from "@/lib/ai/evacuation-guidance";

const PAGE_SIZE = 10;

const VALID_STATUSES = [
  "ALL",
  "PENDING",
  "ASSIGNED",
  "EVACUATED",
  "CANCELLED",
] as const;



const createSchema = z.object({
  incidentId: z.string().min(1),
  originNodeId: z.string().min(1),
  people: z.number().int().min(1).max(100000),
  priority: z.number().int().min(1).max(5).default(3),
}).strict();

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;

    const incidentId = params.get("incidentId");
    const page = Math.max(1, Number(params.get("page")) || 1);
    const status = params.get("status") ?? "ALL";
    const search = params.get("q")?.trim() ?? "";
    const includeOrigins = params.get("includeOrigins") === "1";
    const nodeSearch = params.get("nodeSearch")?.trim() ?? "";

    if (!incidentId) {
      return NextResponse.json(
        { error: "An incident ID is required." },
        { status: 400 },
      );
    }

    if (!VALID_STATUSES.includes(status as (typeof VALID_STATUSES)[number])) {
      return NextResponse.json(
        { error: "Invalid request status filter." },
        { status: 400 },
      );
    }

    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: { id: true },
    });

    if (!incident) {
      return NextResponse.json(
        { error: "Incident not found." },
        { status: 404 },
      );
    }

    const where: Prisma.EvacuationRequestWhereInput = {
      incidentId,
    };

    if (status !== "ALL") {
      where.status = status as
        | "PENDING"
        | "ASSIGNED"
        | "EVACUATED"
        | "CANCELLED";
    }

    if (search) {
      where.OR = [
        {
          originNode: {
            name: {
              contains: search,
              mode: "insensitive",
            },
          },
        },
        {
          id: { contains: search },
        },
      ];
    }

    const [
      requests,
      total,
      groupedCounts,
      originOptions,
    ] = await Promise.all([
      prisma.evacuationRequest.findMany({
        where,
        orderBy: [
          { priority: "desc" },
          { people: "desc" },
        ],
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          people: true,
          priority: true,
          status: true,
          originNode: {
            select: {
              id: true,
              name: true,
              latitude: true,
              longitude: true,
            },
          },
          assignments: {
            orderBy: { id: "asc" },
            select: {
              id: true,
              people: true,
              route: true,
              status: true,
              shelter: {
                select: {
                  id: true,
                  name: true,
                  latitude: true,
                  longitude: true,
                },
              },
            },
          },
        },
      }),

      prisma.evacuationRequest.count({ where }),

      prisma.evacuationRequest.groupBy({
        by: ["status"],
        where: { incidentId },
        _count: { _all: true },
      }),

      includeOrigins
        ? prisma.roadNode.findMany({
            where: {
              incidentId,
              ...(nodeSearch
                ? {
                    name: {
                      contains: nodeSearch,
                      mode: "insensitive",
                    },
                  }
                : {}),
            },
            orderBy: [
              { name: "asc" },
              { id: "asc" },
            ],
            take: 60,
            select: {
              id: true,
              name: true,
              latitude: true,
              longitude: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const countFor = (key: string) =>
      groupedCounts.find((item) => item.status === key)?._count._all ?? 0;

    const counts = {
      pending: countFor("PENDING"),
      assigned: countFor("ASSIGNED"),
      evacuated: countFor("EVACUATED"),
      cancelled: countFor("CANCELLED"),
    };

    return NextResponse.json({
      requests,
      originOptions,
      page,
      pageSize: PAGE_SIZE,
      total,
      totalPages: Math.ceil(total / PAGE_SIZE),
      counts: {
        all:
          counts.pending +
          counts.assigned +
          counts.evacuated +
          counts.cancelled,
        ...counts,
      },
    });
  } catch (error) {
    console.error("[EVACUATION_REQUESTS_GET]", error);

    return NextResponse.json(
      { error: "Unable to load evacuation requests." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const parsed = createSchema.safeParse(await request.json());

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid evacuation request.",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const { incidentId, originNodeId, people, priority } = parsed.data;

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;

      const incident = await tx.incident.findUnique({
        where: { id: incidentId },
        select: { id: true, status: true },
      });

      if (!incident) {
        return { error: "Incident not found.", status: 404 } as const;
      }

      if (incident.status === "RESOLVED") {
        return {
          error: "Requests cannot be created for a resolved incident.",
          status: 409,
        } as const;
      }

      const origin = await tx.roadNode.findFirst({
        where: {
          id: originNodeId,
          incidentId,
        },
        select: { id: true, name: true },
      });

      if (!origin) {
        return {
          error: "The selected origin does not belong to this incident.",
          status: 400,
        } as const;
      }

      const evacuationRequest = await tx.evacuationRequest.create({
        data: {
          incidentId,
          originNodeId,
          people,
          priority,
          status: "PENDING",
        },
        select: {
          id: true,
          people: true,
          priority: true,
          status: true,
          originNode: {
            select: {
              id: true,
              name: true,
              latitude: true,
              longitude: true,
            },
          },
        },
      });

      await tx.auditEvent.create({
        data: {
          incidentId,
          action: "EVACUATION_REQUEST_CREATED",
          summary:
            `Evacuation request created for ${people} people at ${origin.name}.`,
          metadata: {
            requestId: evacuationRequest.id,
            originNodeId,
            people,
            priority,
          },
        },
      });

      return { evacuationRequest } as const;
    });

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }

    let plan: Awaited<ReturnType<typeof recomputeIncidentPlan>> | null = null;
    let replanWarning = false;
    try {
      plan = await recomputeIncidentPlan(incidentId);
    } catch (planError) {
      replanWarning = true;
      console.error("[EVACUATION_REQUEST_CREATE_REPLAN]", planError);
    }

    const safety = await createEvacuationGuidance({
      incidentId,
      requestId: result.evacuationRequest.id,
      people: result.evacuationRequest.people,
      origin: {
        name: result.evacuationRequest.originNode.name,
        latitude: result.evacuationRequest.originNode.latitude,
        longitude: result.evacuationRequest.originNode.longitude,
      },
    });

    return NextResponse.json({
      success: true,
      request: result.evacuationRequest,
      plan,
      replanWarning,
      guidanceStatus: safety.status,
      guidance: safety.guidance,
      message: replanWarning
        ? "Request created. Automatic allocation needs a retry. Immediate safety guidance is shown separately."
        : "Request created and added to the evacuation plan.",
    }, { status: 201 });
  } catch (error) {
    console.error("[EVACUATION_REQUESTS_POST]", error);

    return NextResponse.json(
      { error: "Unable to create evacuation request." },
      { status: 500 },
    );
  }
}