import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { initializeIncidentGeography } from "@/lib/geography/initialize-incident";

type RouteContext = {
  params: Promise<{ incidentId: string }>;
};

export async function GET(
  _request: Request,
  { params }: RouteContext,
) {
  try {
    const { incidentId } = await params;

    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: {
        id: true,
        title: true,
        centerLatitude: true,
        centerLongitude: true,
        roadNetworkStatus: true,
        facilityDiscoveryStatus: true,
        roadNetworkError: true,
        facilityDiscoveryError: true,
        geographyUpdatedAt: true,
      },
    });

    if (!incident) {
      return NextResponse.json(
        { error: "Incident not found." },
        { status: 404 },
      );
    }

    const [roadNodeCount, roadEdgeCount] = await Promise.all([
      prisma.roadNode.count({
        where: { incidentId },
      }),
      prisma.roadEdge.count({
        where: { incidentId },
      }),
    ]);

    return NextResponse.json(
      {
        ...incident,
        latitude: incident.centerLatitude,
        longitude: incident.centerLongitude,
        roadNodeCount,
        roadEdgeCount,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("[GEOGRAPHY_STATUS_GET]", error);

    return NextResponse.json(
      { error: "Unable to retrieve geographic status." },
      { status: 500 },
    );
  }
}

export async function POST(
  _request: Request,
  { params }: RouteContext,
) {
  try {
    const { incidentId } = await params;

    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: {
        id: true,
        status: true,
        roadNetworkStatus: true,
        facilityDiscoveryStatus: true,
      },
    });

    if (!incident) {
      return NextResponse.json(
        { error: "Incident not found." },
        { status: 404 },
      );
    }

    if (incident.status === "RESOLVED") {
      return NextResponse.json(
        { error: "Resolved incidents cannot be refreshed." },
        { status: 409 },
      );
    }

    if (
      incident.roadNetworkStatus === "RUNNING" ||
      incident.facilityDiscoveryStatus === "RUNNING"
    ) {
      return NextResponse.json(
        {
          success: true,
          queued: false,
          message: "Geographic initialization is already running.",
        },
        { status: 202 },
      );
    }

    const claim = await prisma.incident.updateMany({
      where: {
        id: incidentId,
        status: { not: "RESOLVED" },
        roadNetworkStatus: incident.roadNetworkStatus,
        facilityDiscoveryStatus: incident.facilityDiscoveryStatus,
      },
      data: {
        roadNetworkStatus: "RUNNING",
        facilityDiscoveryStatus: "RUNNING",
        roadNetworkError: null,
        facilityDiscoveryError: null,
      },
    });

    if (claim.count !== 1) {
      return NextResponse.json(
        {
          success: true,
          queued: false,
          message:
            "Another geographic refresh has already started.",
        },
        { status: 202 },
      );
    }

    after(async () => {
      try {
        await initializeIncidentGeography(incidentId);
      } catch (error) {
        console.error(
          "[GEOGRAPHY_RETRY_INITIALIZATION]",
          error,
        );
      }
    });

    return NextResponse.json(
      {
        success: true,
        queued: true,
        message:
          "Road-network and facility discovery refresh has been queued.",
      },
      { status: 202 },
    );
  } catch (error) {
    console.error("[GEOGRAPHY_RETRY]", error);

    return NextResponse.json(
      { error: "Unable to retry geographic initialization." },
      { status: 500 },
    );
  }
}