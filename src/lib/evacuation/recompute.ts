
import "server-only";

import { prisma } from "@/lib/prisma";
import { allocateEvacuations } from "./engine";

export class IncidentPlanError extends Error {
  readonly status: 404 | 409;

  constructor(message: string, status: 404 | 409) {
    super(message);
    this.name = "IncidentPlanError";
    this.status = status;
  }
}

export async function recomputeIncidentPlan(
  incidentId: string,
) {
  if (!incidentId?.trim()) {
    throw new IncidentPlanError(
      "An incident ID is required.",
      404,
    );
  }

  return prisma.$transaction(
    async (tx) => {
      // Serialize all planning mutations for this incident.
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;

      const incident = await tx.incident.findUnique({
        where: { id: incidentId },
        select: {
          id: true,
          status: true,
        },
      });

      if (!incident) {
        throw new IncidentPlanError(
          "Incident not found.",
          404,
        );
      }

      if (incident.status === "RESOLVED") {
        throw new IncidentPlanError(
          "A resolved incident cannot be replanned.",
          409,
        );
      }

      const [
        nodes,
        edges,
        requests,
        previousAssignments,
      ] = await Promise.all([
        tx.roadNode.findMany({
          where: { incidentId },
          select: {
            id: true,
            latitude: true,
            longitude: true,
          },
        }),

        tx.roadEdge.findMany({
          where: { incidentId },
          select: {
            fromNodeId: true,
            toNodeId: true,
            travelMinutes: true,
            isClosed: true,
          },
        }),

        tx.evacuationRequest.findMany({
          where: {
            incidentId,
            status: {
              in: ["PENDING", "ASSIGNED"],
            },
          },
          orderBy: [
            { priority: "desc" },
            { people: "desc" },
          ],
          select: {
            id: true,
            originNodeId: true,
            people: true,
            priority: true,
            status: true,
          },
        }),

        // Cancelled requests are deliberately included here:
        // stale ACTIVE assignments must release their capacity.
        tx.assignment.findMany({
          where: {
            status: "ACTIVE",
            request: {
              is: { incidentId },
            },
          },
          select: {
            id: true,
            requestId: true,
            shelterId: true,
            people: true,
            route: true,
          },
        }),
      ]);

      for (const assignment of previousAssignments) {
        if (
          !Number.isInteger(assignment.people) ||
          assignment.people <= 0
        ) {
          throw new Error(
            `Active assignment ${assignment.id} has an invalid people count. Replanning was rolled back.`,
          );
        }
      }

      const eligibleRequestIds = new Set(
        requests.map((request) => request.id),
      );

      const previousRoutes = new Map<string, string[]>();

      for (const assignment of previousAssignments) {
        if (!eligibleRequestIds.has(assignment.requestId)) {
          continue;
        }

        const route = Array.isArray(assignment.route)
          ? assignment.route.filter(
              (node): node is string =>
                typeof node === "string",
            )
          : [];

        const entries =
          previousRoutes.get(assignment.requestId) ?? [];

        entries.push(
          `${assignment.shelterId}:${assignment.people}:${route.join(">")}`,
        );

        previousRoutes.set(
          assignment.requestId,
          entries,
        );
      }

      const releasedCapacity = new Map<string, number>();

      for (const assignment of previousAssignments) {
        releasedCapacity.set(
          assignment.shelterId,
          (
            releasedCapacity.get(assignment.shelterId) ?? 0
          ) + assignment.people,
        );
      }

      // Retire all old active allocations. The transaction guarantees
      // that a failure later in this process rolls these changes back.
      if (previousAssignments.length) {
        await tx.assignment.updateMany({
          where: {
            id: {
              in: previousAssignments.map(
                (assignment) => assignment.id,
              ),
            },
            status: "ACTIVE",
          },
          data: {
            status: "CANCELLED",
          },
        });
      }

      // Release the old active occupancy with a lower-bound guard.
      for (
        const [shelterId, people] of releasedCapacity
      ) {
        const released = await tx.shelter.updateMany({
          where: {
            id: shelterId,
            incidentId,
            occupied: {
              gte: people,
            },
          },
          data: {
            occupied: {
              decrement: people,
            },
          },
        });

        if (released.count !== 1) {
          throw new Error(
            `Shelter capacity is inconsistent for ${shelterId}. Replanning was rolled back.`,
          );
        }
      }

      // Previous assigned requests are temporarily made pending.
      // The allocator below will assign them again if capacity and routes
      // still permit the complete request to be accommodated.
      const previouslyAssignedIds = requests
        .filter(
          (request) => request.status === "ASSIGNED",
        )
        .map((request) => request.id);

      if (previouslyAssignedIds.length) {
        await tx.evacuationRequest.updateMany({
          where: {
            id: {
              in: previouslyAssignedIds,
            },
            incidentId,
            status: "ASSIGNED",
          },
          data: {
            status: "PENDING",
          },
        });
      }

      const shelters = await tx.shelter.findMany({
        where: { incidentId },
        select: {
          id: true,
          latitude: true,
          longitude: true,
          capacity: true,
          occupied: true,
          isAvailable: true,
          isVerified: true,
        },
      });

      const result = allocateEvacuations(
        nodes,
        edges,
        shelters,
        requests.map((request) => ({
          id: request.id,
          originNodeId: request.originNodeId,
          people: request.people,
          priority: request.priority,
        })),
      );

      if (result.allocations.length) {
        await tx.assignment.createMany({
          data: result.allocations.map((allocation) => ({
            requestId: allocation.requestId,
            shelterId: allocation.shelterId,
            people: allocation.people,
            route: allocation.route,
            status: "ACTIVE",
          })),
        });

        const shelterTotals = new Map<string, number>();

        for (const allocation of result.allocations) {
          shelterTotals.set(
            allocation.shelterId,
            (
              shelterTotals.get(allocation.shelterId) ?? 0
            ) + allocation.people,
          );
        }

        const shelterCapacity = new Map(
          shelters.map((shelter) => [
            shelter.id,
            shelter.capacity,
          ]),
        );

        for (
          const [shelterId, people] of shelterTotals
        ) {
          const capacity =
            shelterCapacity.get(shelterId);

          if (capacity === undefined) {
            throw new Error(
              `Shelter ${shelterId} disappeared during replanning.`,
            );
          }

          const allocated = await tx.shelter.updateMany({
            where: {
              id: shelterId,
              incidentId,
              occupied: {
                lte: capacity - people,
              },
            },
            data: {
              occupied: {
                increment: people,
              },
            },
          });

          if (allocated.count !== 1) {
            throw new Error(
              `Shelter capacity changed during replanning for ${shelterId}. Replanning was rolled back.`,
            );
          }
        }

        const assignedRequestIds = [
          ...new Set(
            result.allocations.map(
              (allocation) => allocation.requestId,
            ),
          ),
        ];

        await tx.evacuationRequest.updateMany({
          where: {
            id: {
              in: assignedRequestIds,
            },
            incidentId,
            status: "PENDING",
          },
          data: {
            status: "ASSIGNED",
          },
        });
      }

      // Compare the previous and next assignments to identify
      // actual reallocation changes.
      const nextRoutes = new Map<string, string[]>();

      for (const allocation of result.allocations) {
        const entries =
          nextRoutes.get(allocation.requestId) ?? [];

        entries.push(
          `${allocation.shelterId}:${allocation.people}:${allocation.route.join(">")}`,
        );

        nextRoutes.set(
          allocation.requestId,
          entries,
        );
      }

      let reroutedRequests = 0;

      for (
        const [requestId, previous] of previousRoutes
      ) {
        const next =
          nextRoutes.get(requestId) ?? [];

        if (
          [...previous].sort().join("|") !==
          [...next].sort().join("|")
        ) {
          reroutedRequests++;
        }
      }

      const releasedPeople = previousAssignments.reduce(
        (sum, assignment) =>
          sum + assignment.people,
        0,
      );

      const peopleAssigned = result.allocations.reduce(
        (sum, allocation) =>
          sum + allocation.people,
        0,
      );

      const assignedRequestIds = new Set(
        result.allocations.map(
          (allocation) => allocation.requestId,
        ),
      );

      const requestById = new Map(
        requests.map((request) => [
          request.id,
          request,
        ]),
      );

      const peopleUnassigned = result.unassigned.reduce(
        (sum, requestId) =>
          sum +
          (requestById.get(requestId)?.people ?? 0),
        0,
      );

      const assignedRequests =
        assignedRequestIds.size;

      const unassignedRequests =
        result.unassigned.length;

      const summary =
        `Recomputed evacuation plan: ${result.allocations.length} allocations across ` +
        `${assignedRequests} requests, ${peopleAssigned} people assigned, ` +
        `${unassignedRequests} requests (${peopleUnassigned} people) unassigned, ` +
        `${reroutedRequests} existing requests changed allocation.`;

      await tx.auditEvent.create({
        data: {
          incidentId,
          action: "EVACUATION_PLAN_RECOMPUTED",
          summary,
          metadata: {
            assignments: result.allocations.length,
            reroutedRequests,
            unassigned: result.unassigned,
            peopleAssigned,
            assignedRequests,
            unassignedRequests,
            peopleUnassigned,
            releasedAssignments: previousAssignments.length,
            releasedPeople,
            roadNodes: nodes.length,
            roadEdges: edges.length,
            closedRoads: edges.filter(
              (edge) => edge.isClosed,
            ).length,
          },
        },
      });

      return {
        allocations: result.allocations,
        unassigned: result.unassigned,
        reroutedRequests,
        releasedAssignments: previousAssignments.length,
        releasedPeople,
        peopleAssigned,
        assignedRequests,
        unassignedRequests,
        peopleUnassigned,
        allocationCount: result.allocations.length,
        requestsConsidered: requests.length,
      };
    },
    {
      maxWait: 15000,
      timeout: 120000,
    },
  );
}
