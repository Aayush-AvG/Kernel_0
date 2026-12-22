
import { NextResponse } from "next/server";
import {
  IncidentPlanError,
  recomputeIncidentPlan,
} from "@/lib/evacuation/recompute";

type RouteContext = {
  params: Promise<{
    incidentId: string;
  }>;
};

export async function POST(
  _request: Request,
  { params }: RouteContext,
) {
  try {
    const { incidentId } = await params;

    if (!incidentId?.trim()) {
      return NextResponse.json(
        { error: "An incident ID is required." },
        { status: 400 },
      );
    }

    // Incident lock and lifecycle validation happen inside
    // the same transaction as the allocation writes.
    const result = await recomputeIncidentPlan(incidentId);

    return NextResponse.json(
      {
        success: true,
        ...result,
        recalculatedAt: new Date().toISOString(),
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    if (error instanceof IncidentPlanError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }

    console.error(
      "[INCIDENT_PLAN_RECOMPUTE]",
      error,
    );

    return NextResponse.json(
      {
        error:
          "Unable to recalculate the evacuation plan. Check server logs for details.",
      },
      { status: 500 },
    );
  }
}
