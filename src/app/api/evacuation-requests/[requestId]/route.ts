
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recomputeIncidentPlan } from "@/lib/evacuation/recompute";
import { createEvacuationGuidance } from "@/lib/ai/evacuation-guidance";
import { z } from "zod";

type RouteContext = {
  params: Promise<{ requestId: string }>;
};

const statusSchema = z.object({
  status: z.enum(["CANCELLED", "EVACUATED"]),
}).strict();

const editSchema = z.object({
  originNodeId: z.string().min(1).optional(),
  people: z.number().int().min(1).max(100000).optional(),
  priority: z.number().int().min(1).max(5).optional(),
}).strict().refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field must be updated." },
);

export async function PATCH(
  request: Request,
  context: RouteContext,
) {
  try {
    const { requestId } = await context.params;
    const body = await request.json();

    const statusUpdate = statusSchema.safeParse(body);
    const edit = statusUpdate.success
      ? null
      : editSchema.safeParse(body);

    if (!statusUpdate.success && (!edit || !edit.success)) {
      return NextResponse.json(
        { error: "Invalid request update." },
        { status: 400 },
      );
    }

    const snapshot = await prisma.evacuationRequest.findUnique({
      where: { id: requestId },
      select: { id: true, incidentId: true },
    });

    if (!snapshot) {
      return NextResponse.json(
        { error: "Evacuation request not found." },
        { status: 404 },
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${snapshot.incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;

      const existing = await tx.evacuationRequest.findFirst({
        where: {
          id: requestId,
          incidentId: snapshot.incidentId,
        },
        select: {
          id: true,
          incidentId: true,
          people: true,
          priority: true,
          status: true,
        },
      });

      if (!existing) {
        return {
          error: "Evacuation request not found.",
          httpStatus: 404,
        } as const;
      }

      const incident = await tx.incident.findUnique({
        where: { id: existing.incidentId },
        select: { status: true },
      });

      if (incident?.status === "RESOLVED") {
        return {
          error: "Resolved incidents cannot be modified.",
          httpStatus: 409,
        } as const;
      }

      if (statusUpdate.success) {
        const nextStatus = statusUpdate.data.status;

        if (
          nextStatus === "CANCELLED" &&
          !["PENDING", "ASSIGNED"].includes(existing.status)
        ) {
          return {
            error: "Only pending or assigned requests can be cancelled.",
            httpStatus: 409,
          } as const;
        }

        if (
          nextStatus === "EVACUATED" &&
          existing.status !== "ASSIGNED"
        ) {
          return {
            error: "Only assigned requests can be marked evacuated.",
            httpStatus: 409,
          } as const;
        }

        await tx.evacuationRequest.update({
          where: { id: requestId },
          data: { status: nextStatus },
        });

        if (nextStatus === "EVACUATED") {
          await tx.assignment.updateMany({
            where: {
              requestId,
              status: "ACTIVE",
            },
            data: {
              status: "COMPLETED",
            },
          });
        }

        await tx.auditEvent.create({
          data: {
            incidentId: existing.incidentId,
            action:
              nextStatus === "CANCELLED"
                ? "EVACUATION_REQUEST_CANCELLED"
                : "EVACUATION_COMPLETED",
            summary:
              nextStatus === "CANCELLED"
                ? `Evacuation request ${requestId} was cancelled.`
                : `Evacuation request ${requestId} was marked evacuated.`,
            metadata: {
              requestId,
              previousStatus: existing.status,
              newStatus: nextStatus,
            },
          },
        });

        return {
          success: true,
          status: nextStatus,
          requiresReplan: nextStatus === "CANCELLED",
        } as const;
      }

      if (!edit || !edit.success) {
        return {
          error: "Invalid request update.",
          httpStatus: 400,
        } as const;
      }

      if (!["PENDING", "ASSIGNED"].includes(existing.status)) {
        return {
          error: "Only pending or assigned requests can be edited.",
          httpStatus: 409,
        } as const;
      }

      const changes = edit.data;

      if (changes.originNodeId) {
        const origin = await tx.roadNode.findFirst({
          where: {
            id: changes.originNodeId,
            incidentId: existing.incidentId,
          },
          select: { id: true },
        });

        if (!origin) {
          return {
            error: "The selected origin does not belong to this incident.",
            httpStatus: 400,
          } as const;
        }
      }

      const updated = await tx.evacuationRequest.update({
        where: { id: requestId },
        data: changes,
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
          incidentId: existing.incidentId,
          action: "EVACUATION_REQUEST_UPDATED",
          summary: `Evacuation request ${requestId} was updated.`,
          metadata: {
            requestId,
            previous: {
              people: existing.people,
              priority: existing.priority,
            },
            changes,
          },
        },
      });

      return {
        success: true,
        status: updated.status,
        request: updated,
        requiresReplan: true,
      } as const;
    });

    // All transaction errors use httpStatus.
    // Successful results retain status as the request status.
    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus },
      );
    }

    if (!result.requiresReplan) {
      return NextResponse.json(result);
    }

    try {
    const plan = await recomputeIncidentPlan(snapshot.incidentId);

const updatedRequest =
  "request" in result ? result.request : undefined;

const safety = updatedRequest
  ? await createEvacuationGuidance({
      incidentId: snapshot.incidentId,
      requestId,
      people: updatedRequest.people,
      origin: {
        name: updatedRequest.originNode.name,
        latitude: updatedRequest.originNode.latitude,
        longitude: updatedRequest.originNode.longitude,
      },
    })
  : null;

      return NextResponse.json({
        ...result,
        plan,
        ...(safety ? { guidanceStatus: safety.status, guidance: safety.guidance } : {}),
        message:
          result.status === "CANCELLED"
            ? "Request cancelled and released capacity has been reassigned where possible."
            : "Request updated, the plan recalculated and immediate guidance refreshed.",
      });
    } catch (planError) {
      console.error("[EVACUATION_REQUEST_REPLAN]", planError);

      return NextResponse.json({
        ...result,
        replanWarning: true,
        ...( "request" in result ? { guidanceStatus: "UNAVAILABLE", guidance: null } : {}),
        message:
          "The request update was saved, but automatic replanning needs to be retried. Follow current responder instructions until the plan is refreshed.",
      });
    }
  } catch (error) {
    console.error("[EVACUATION_REQUEST_PATCH]", error);

    return NextResponse.json(
      { error: "Unable to update evacuation request." },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: Request,
  context: RouteContext,
) {
  try {
    const { requestId } = await context.params;

    const snapshot = await prisma.evacuationRequest.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        incidentId: true,
      },
    });

    if (!snapshot) {
      return NextResponse.json(
        { error: "Evacuation request not found." },
        { status: 404 },
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${snapshot.incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;

      const existing = await tx.evacuationRequest.findFirst({
        where: {
          id: requestId,
          incidentId: snapshot.incidentId,
        },
        select: {
          id: true,
          incidentId: true,
          status: true,
          _count: {
            select: { assignments: true },
          },
        },
      });

      if (!existing) {
        return {
          error: "Request not found.",
          httpStatus: 404,
        } as const;
      }

      if (!["PENDING", "CANCELLED"].includes(existing.status)) {
        return {
          error:
            "Only pending or cancelled requests can be permanently deleted. Cancel assigned requests first; completed evacuations are retained.",
          httpStatus: 409,
        } as const;
      }

      const activeAssignments = await tx.assignment.count({
        where: {
          requestId,
          status: "ACTIVE",
        },
      });

      if (activeAssignments > 0) {
        return {
          error:
            "This request still has active shelter allocations. Recalculate the incident plan before deleting it.",
          httpStatus: 409,
        } as const;
      }

      await tx.auditEvent.create({
        data: {
          incidentId: existing.incidentId,
          action: "EVACUATION_REQUEST_DELETED",
          summary: `Evacuation request ${requestId} was permanently deleted.`,
          metadata: {
            requestId,
            previousStatus: existing.status,
            assignmentRecordsDeleted: existing._count.assignments,
          },
        },
      });

      await tx.evacuationRequest.delete({
        where: { id: requestId },
      });

      return { success: true } as const;
    });

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus },
      );
    }

    return NextResponse.json({
      success: true,
      message: "Evacuation request permanently deleted.",
    });
  } catch (error) {
    console.error("[EVACUATION_REQUEST_DELETE]", error);

    return NextResponse.json(
      { error: "Unable to delete evacuation request." },
      { status: 500 },
    );
  }
}
