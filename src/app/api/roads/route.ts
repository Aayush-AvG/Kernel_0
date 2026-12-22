import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { recomputeIncidentPlan } from "@/lib/evacuation/recompute";

const DEFAULT_PAGE_SIZE = 15;
const MAX_PAGE_SIZE = 2000;

const createRoadSchema = z.object({
  incidentId: z.string().trim().min(1),
  fromNodeId: z.string().trim().min(1),
  toNodeId: z.string().trim().min(1),
  distanceMeters: z.number().finite().positive().max(1_000_000),
  travelMinutes: z.number().finite().positive().max(10_000),
  isClosed: z.boolean().optional().default(false),
});

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    const incidentId = params.get("incidentId");
    const page = Math.max(1, Math.floor(Number(params.get("page")) || 1));
    const requestedPageSize = Number(params.get("pageSize")) || DEFAULT_PAGE_SIZE;
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(requestedPageSize)));
    const search = params.get("q")?.trim() ?? "";
    const status = params.get("status") ?? "ALL";
    if (!incidentId) return NextResponse.json({ error: "An incident ID is required." }, { status: 400 });
    if (!["ALL", "OPEN", "CLOSED"].includes(status)) return NextResponse.json({ error: "Invalid road status filter." }, { status: 400 });

    const incident = await prisma.incident.findUnique({ where: { id: incidentId }, select: { id: true, title: true } });
    if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });

    const baseWhere = { incidentId };
    const where = {
      ...baseWhere,
      ...(status === "OPEN" ? { isClosed: false } : {}),
      ...(status === "CLOSED" ? { isClosed: true } : {}),
      ...(search ? { OR: [
        { fromNode: { name: { contains: search, mode: "insensitive" as const } } },
        { toNode: { name: { contains: search, mode: "insensitive" as const } } },
      ] } : {}),
    };

    const [roads, total, groupedCounts, nodes] = await Promise.all([
      prisma.roadEdge.findMany({
        where,
        select: {
          id: true, distanceMeters: true, travelMinutes: true, isClosed: true,
          fromNode: { select: { id: true, name: true, latitude: true, longitude: true } },
          toNode: { select: { id: true, name: true, latitude: true, longitude: true } },
        },
        orderBy: [{ fromNode: { name: "asc" } }, { toNode: { name: "asc" } }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.roadEdge.count({ where }),
      prisma.roadEdge.groupBy({ by: ["isClosed"], where: baseWhere, _count: { _all: true } }),
      prisma.roadNode.findMany({
        where: { incidentId },
        select: { id: true, name: true, latitude: true, longitude: true },
        orderBy: { name: "asc" },
        take: 2000,
      }),
    ]);

    const open = groupedCounts.find((item) => !item.isClosed)?._count._all ?? 0;
    const closed = groupedCounts.find((item) => item.isClosed)?._count._all ?? 0;
    return NextResponse.json({ incident, roads, nodes, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)), counts: { all: open + closed, open, closed } }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[ROADS_GET]", error);
    return NextResponse.json({ error: "Unable to load road segments." }, { status: 500 });
  }
}


export async function POST(request: NextRequest) {
  try {
    const parsed = createRoadSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Provide valid start and end nodes, distance, and travel time." }, { status: 400 });
    }

    const input = parsed.data;
    if (input.fromNodeId === input.toNodeId) {
      return NextResponse.json({ error: "A road segment must connect two different nodes." }, { status: 400 });
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${input.incidentId}))`;
      const incident = await tx.incident.findUnique({ where: { id: input.incidentId }, select: { status: true } });
      if (!incident) return { error: "Incident not found.", status: 404 } as const;
      if (incident.status === "RESOLVED") return { error: "Resolved incidents cannot be modified.", status: 409 } as const;

      const nodes = await tx.roadNode.findMany({
        where: { incidentId: input.incidentId, id: { in: [input.fromNodeId, input.toNodeId] } },
        select: { id: true, name: true },
      });
      if (nodes.length !== 2) return { error: "Both road nodes must belong to this incident.", status: 400 } as const;

      const duplicate = await tx.roadEdge.findFirst({
        where: { incidentId: input.incidentId, fromNodeId: input.fromNodeId, toNodeId: input.toNodeId },
        select: { id: true },
      });
      if (duplicate) return { error: "This directed road segment already exists.", status: 409 } as const;

      const edge = await tx.roadEdge.create({
        data: {
          incidentId: input.incidentId,
          fromNodeId: input.fromNodeId,
          toNodeId: input.toNodeId,
          distanceMeters: input.distanceMeters,
          travelMinutes: input.travelMinutes,
          isClosed: input.isClosed,
        },
        include: {
          fromNode: { select: { id: true, name: true, latitude: true, longitude: true } },
          toNode: { select: { id: true, name: true, latitude: true, longitude: true } },
        },
      });
      await tx.auditEvent.create({
        data: {
          incidentId: input.incidentId,
          action: "ROAD_ADDED",
          summary: `Road segment ${edge.fromNode.name} → ${edge.toNode.name} was added.`,
          metadata: { edgeId: edge.id, distanceMeters: edge.distanceMeters, travelMinutes: edge.travelMinutes },
        },
      });
      return { edge } as const;
    });

    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
    try {
      const plan = await recomputeIncidentPlan(input.incidentId);
      return NextResponse.json({ ...result.edge, plan }, { status: 201 });
    } catch (error) {
      console.error("[ROAD_CREATE_REPLAN]", error);
      return NextResponse.json({ ...result.edge, replanWarning: true, message: "Road was added, but the evacuation plan could not be recalculated." }, { status: 201 });
    }
  } catch (error) {
    console.error("[ROADS_POST]", error);
    return NextResponse.json({ error: "Unable to add road segment." }, { status: 500 });
  }
}
