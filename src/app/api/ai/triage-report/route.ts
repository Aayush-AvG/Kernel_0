import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { triageIncidentReport } from "@/lib/ai/gemini-triage";
import { allocateEvacuations } from "@/lib/evacuation/engine";
import { distanceMeters } from "@/lib/geography/distance";

const requestSchema = z.object({
  incidentId: z.string().min(1),
  reportText: z.string().trim().min(20).max(12000),
  locationText: z.string().trim().min(2).max(240),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  planningPeople: z.number().int().min(1).max(100000),
}).strict();

const MAX_ORIGIN_CONNECTOR_METERS = 1500;

export async function POST(request: Request) {
  try {
    const parsed = requestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Provide a report, selected location, incident and confirmed planning group size.", details: parsed.error.flatten() }, { status: 400 });
    }

    const input = parsed.data;
    const incident = await prisma.incident.findUnique({
      where: { id: input.incidentId },
      select: { id: true, title: true, status: true },
    });
    if (!incident) return NextResponse.json({ error: "Selected incident was not found." }, { status: 404 });
    if (incident.status === "RESOLVED") return NextResponse.json({ error: "A resolved incident cannot receive a new triage plan." }, { status: 409 });

    const { draft, model } = await triageIncidentReport({ reportText: input.reportText, locationText: input.locationText });

    const [nodes, edges, shelters] = await Promise.all([
      prisma.roadNode.findMany({ where: { incidentId: incident.id }, select: { id: true, name: true, latitude: true, longitude: true, type: true } }),
      prisma.roadEdge.findMany({ where: { incidentId: incident.id }, select: { fromNodeId: true, toNodeId: true, travelMinutes: true, isClosed: true } }),
      prisma.shelter.findMany({ where: { incidentId: incident.id, isVerified: true, isAvailable: true }, select: { id: true, name: true, facilityType: true, latitude: true, longitude: true, capacity: true, occupied: true, isAvailable: true, isVerified: true } }),
    ]);

    const nearestNode = [...nodes].map((node) => ({
      node,
      distance: distanceMeters(input.latitude, input.longitude, node.latitude, node.longitude),
    })).sort((a, b) => a.distance - b.distance)[0];

    if (!nearestNode || nearestNode.distance > MAX_ORIGIN_CONNECTOR_METERS) {
      return NextResponse.json({
        success: true,
        model,
        draft,
        incident: { id: incident.id, title: incident.title },
        planning: { status: "NO_NEARBY_ROAD_NODE", message: "The selected report location is more than 1.5 km from this incident's road network. Add or correct the road network before routing." },
        recommendations: [],
        routeOrigin: { latitude: input.latitude, longitude: input.longitude, label: input.locationText },
      });
    }

    const eligibleShelters = shelters.filter((shelter) => shelter.capacity > shelter.occupied);
    const planning = allocateEvacuations(
      nodes,
      edges,
      eligibleShelters,
      [{ id: "triage-preview", originNodeId: nearestNode.node.id, people: input.planningPeople, priority: draft.severityEstimate }],
    );

    const shelterMap = new Map(eligibleShelters.map((shelter) => [shelter.id, shelter]));
    const nodeMap = new Map(nodes.map((node) => [node.id, node]));

    const recommendations = planning.allocations.map((allocation, index) => {
      const shelter = shelterMap.get(allocation.shelterId)!;
      const routePoints = allocation.route.flatMap((nodeId) => {
        const node = nodeMap.get(nodeId);
        return node ? [{ id: node.id, name: node.name, latitude: node.latitude, longitude: node.longitude }] : [];
      });
      return {
        rank: index + 1,
        shelter: { id: shelter.id, name: shelter.name, facilityType: shelter.facilityType, latitude: shelter.latitude, longitude: shelter.longitude, capacity: shelter.capacity, occupied: shelter.occupied, remainingCapacity: shelter.capacity - shelter.occupied },
        people: allocation.people,
        estimatedTravelMinutes: Math.round(allocation.minutes * 10) / 10,
        routeNodeIds: allocation.route,
        routePoints,
      };
    });

    return NextResponse.json({
      success: true,
      model,
      draft,
      incident: { id: incident.id, title: incident.title },
      planning: {
        status: recommendations.length ? "ROUTE_PREVIEW_READY" : "NO_VERIFIED_REACHABLE_SHELTER",
        planningPeople: input.planningPeople,
        originNode: { ...nearestNode.node, distanceFromReportMeters: Math.round(nearestNode.distance) },
        unassigned: planning.unassigned.length > 0,
        note: "Recommendations are deterministic route previews using verified, available shelters and current open road edges. No request, assignment or dispatch has been created.",
      },
      routeOrigin: { latitude: input.latitude, longitude: input.longitude, label: input.locationText },
      recommendations,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[AI_TRIAGE_REPORT]", error);
    const message = error instanceof Error ? error.message : "Unable to analyse this report.";
    const status = message.includes("GEMINI_API_KEY") ? 503 : message.includes("quota") ? 429 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
