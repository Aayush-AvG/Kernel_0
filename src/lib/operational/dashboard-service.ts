import "server-only";

import { prisma } from "@/lib/prisma";

export async function getOperationalSummary(incidentId: string) {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: {
      id: true,
      title: true,
      severity: true,
      status: true,
      updatedAt: true,
      centerLatitude: true,
      centerLongitude: true,
      roadNetworkStatus: true,
      facilityDiscoveryStatus: true,
      roadNetworkError: true,
      facilityDiscoveryError: true,
      geographyUpdatedAt: true,
    },
  });

  if (!incident) return null;

  const [
    totalRequests,
    pendingRequests,
    assignedRequests,
    evacuatedRequests,
    cancelledRequests,
    pendingPeople,
    assignedPeople,
    shelterStats,
    totalRoads,
    closedRoads,
    totalReports,
    awaitingReview,
    activity,
  ] = await Promise.all([
    prisma.evacuationRequest.count({ where: { incidentId } }),
    prisma.evacuationRequest.count({
      where: { incidentId, status: "PENDING" },
    }),
    prisma.evacuationRequest.count({
      where: { incidentId, status: "ASSIGNED" },
    }),
    prisma.evacuationRequest.count({
      where: { incidentId, status: "EVACUATED" },
    }),
    prisma.evacuationRequest.count({
      where: { incidentId, status: "CANCELLED" },
    }),
    prisma.evacuationRequest.aggregate({
      where: { incidentId, status: "PENDING" },
      _sum: { people: true },
    }),
    prisma.assignment.aggregate({
      where: {
        request: { incidentId },
        status: "ACTIVE",
      },
      _sum: { people: true },
    }),
    prisma.shelter.aggregate({
      where: { incidentId },
      _count: { id: true },
      _sum: { occupied: true, capacity: true },
    }),
    prisma.roadEdge.count({ where: { incidentId } }),
    prisma.roadEdge.count({ where: { incidentId, isClosed: true } }),
    prisma.incidentReport.count({ where: { incidentId } }),
    prisma.incidentReport.count({
      where: { incidentId, reviewed: false },
    }),
    prisma.auditEvent.findMany({
      where: { incidentId },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        action: true,
        summary: true,
        createdAt: true,
      },
    }),
  ]);

  const capacity = shelterStats._sum.capacity ?? 0;
  const occupied = shelterStats._sum.occupied ?? 0;

  return {
    incident,
    evacuation: {
      totalRequests,
      pendingRequests,
      assignedRequests,
      evacuatedRequests,
      cancelledRequests,
      peopleAwaiting: pendingPeople._sum.people ?? 0,
      peopleAssigned: assignedPeople._sum.people ?? 0,
    },
    shelters: {
      total: shelterStats._count.id,
      occupied,
      capacity,
      available: Math.max(0, capacity - occupied),
    },
    network: {
      totalRoads,
      closedRoads,
    },
    reports: {
      total: totalReports,
      awaitingReview,
    },
    activity,
    lastUpdated: new Date().toISOString(),
  };
}