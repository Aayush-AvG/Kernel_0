import { connection, NextRequest, NextResponse } from "next/server";
import { getOperationalSummary } from "@/lib/operational/dashboard-service";

export async function GET(request: NextRequest) {
  await connection();

  try {
    const incidentId = request.nextUrl.searchParams.get("incidentId");

    if (!incidentId) {
      return NextResponse.json(
        { error: "An incident ID is required." },
        { status: 400 },
      );
    }

    const summary = await getOperationalSummary(incidentId);

    if (!summary) {
      return NextResponse.json(
        { error: "Incident not found." },
        { status: 404 },
      );
    }

    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[OPERATIONAL_SUMMARY]", error);

    return NextResponse.json(
      { error: "Unable to retrieve operational data." },
      { status: 500 },
    );
  }
}