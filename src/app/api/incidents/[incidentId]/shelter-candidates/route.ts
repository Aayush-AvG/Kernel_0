import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { distanceMeters } from "@/lib/geography/distance";

type RouteContext = {
  params: Promise<{ incidentId: string }>;
};

const importSchema = z.object({
  sourceRef: z.string().regex(/^(node|way|relation)\/\d+$/),
  capacity: z.number().int().positive().max(100000),
}).strict();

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
        centerLatitude: true,
        centerLongitude: true,
        facilityDiscoveryStatus: true,
        facilityDiscoveryError: true,
      },
    });

    if (!incident) {
      return NextResponse.json(
        { error: "Incident not found." },
        { status: 404 },
      );
    }

    if (
      incident.centerLatitude === null ||
      incident.centerLongitude === null
    ) {
      return NextResponse.json(
        { error: "Incident location is not configured." },
        { status: 409 },
      );
    }

    const latitudeDelta = 5000 / 111000;
    const longitudeDelta =
      5000 /
      (
        111000 *
        Math.max(
          0.2,
          Math.cos(
            (incident.centerLatitude * Math.PI) / 180,
          ),
        )
      );

    const facilities = await prisma.geographicFacility.findMany({
      where: {
        latitude: {
          gte: incident.centerLatitude - latitudeDelta,
          lte: incident.centerLatitude + latitudeDelta,
        },
        longitude: {
          gte: incident.centerLongitude - longitudeDelta,
          lte: incident.centerLongitude + longitudeDelta,
        },
      },
      take: 1000,
    });

    const nearby = facilities
      .map((facility) => ({
        facility,
        distanceMeters: distanceMeters(
          incident.centerLatitude!,
          incident.centerLongitude!,
          facility.latitude,
          facility.longitude,
        ),
      }))
      .filter(
        (entry) => entry.distanceMeters <= 5000,
      )
      .sort(
        (a, b) =>
          a.distanceMeters - b.distanceMeters,
      );

    const refs = nearby.map(
      (entry) => entry.facility.sourceRef,
    );

    const importedShelters = refs.length
      ? await prisma.shelter.findMany({
          where: {
            incidentId,
            source: "OPENSTREETMAP",
            sourceRef: { in: refs },
          },
          select: {
            id: true,
            sourceRef: true,
            isVerified: true,
            isAvailable: true,
          },
        })
      : [];

    const importedMap = new Map(
      importedShelters.map((shelter) => [
        shelter.sourceRef,
        shelter,
      ]),
    );

    const candidates = nearby.map(
      ({ facility }) => {
        const imported = importedMap.get(
          facility.sourceRef,
        );

        return {
          sourceRef: facility.sourceRef,

          // These values are derived. They are not Prisma fields.
          provider: "OPENSTREETMAP",
          providerLabel: "OpenStreetMap",
          providerRef: facility.sourceRef,

          name: facility.name,
          type: facility.facilityType,
          latitude: facility.latitude,
          longitude: facility.longitude,
          operator: facility.operator,
          mappedCapacity: facility.mappedCapacity,
          lastSeenAt: facility.lastSeenAt.toISOString(),
          stale:
            Date.now() - facility.lastSeenAt.getTime() >
            12 * 60 * 60 * 1000,

          imported: Boolean(imported),
          verified: imported?.isVerified ?? false,
          available: imported?.isAvailable ?? false,
          shelterId: imported?.id ?? null,
        };
      },
    );

    return NextResponse.json(
      {
        candidates,
        total: candidates.length,
        radiusMeters: 5000,
        discoveryStatus: incident.facilityDiscoveryStatus,
        discoveryError: incident.facilityDiscoveryError ? "Facility discovery needs a refresh." : null,
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("[SHELTER_CANDIDATES_GET]", error);

    return NextResponse.json(
      { error: "Unable to retrieve saved facility candidates." },
      { status: 500 },
    );
  }
}

export async function POST(
  request: Request,
  { params }: RouteContext,
) {
  try {
    const { incidentId } = await params;
    const parsed = importSchema.safeParse(
      await request.json(),
    );

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid facility details.",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw<{ locked: number }[]>`
        WITH lock_result AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(hashtext(${incidentId}))
        )
        SELECT 1::int AS locked FROM lock_result
      `;

      const incident = await tx.incident.findUnique({
        where: { id: incidentId },
        select: {
          status: true,
          centerLatitude: true,
          centerLongitude: true,
        },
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

      if (
        incident.centerLatitude === null ||
        incident.centerLongitude === null
      ) {
        return {
          error: "Incident location is not configured.",
          status: 409,
        } as const;
      }

      const facility =
        await tx.geographicFacility.findUnique({
          where: {
            sourceRef: parsed.data.sourceRef,
          },
        });

      if (!facility) {
        return {
          error:
            "This facility is not in the saved geographic database. Refresh discovery first.",
          status: 404,
        } as const;
      }

      const distance = distanceMeters(
        incident.centerLatitude,
        incident.centerLongitude,
        facility.latitude,
        facility.longitude,
      );

      if (distance > 5000) {
        return {
          error:
            "This facility is outside the incident discovery radius.",
          status: 422,
        } as const;
      }

      const existing = await tx.shelter.findFirst({
        where: {
          incidentId,
          source: "OPENSTREETMAP",
          sourceRef: facility.sourceRef,
        },
        select: { id: true },
      });

      if (existing) {
        return {
          error: "This facility has already been registered.",
          status: 409,
        } as const;
      }

      const shelter = await tx.shelter.create({
        data: {
          incidentId,
          name: facility.name,
          facilityType: facility.facilityType,
          latitude: facility.latitude,
          longitude: facility.longitude,
          capacity: parsed.data.capacity,
          occupied: 0,
          source: "OPENSTREETMAP",
          sourceRef: facility.sourceRef,
          isVerified: false,
          isAvailable: false,
        },
      });

      await tx.auditEvent.create({
        data: {
          incidentId,
          action: "OSM_FACILITY_IMPORTED",
          summary:
            `Potential facility "${shelter.name}" was registered for operator review.`,
          metadata: {
            shelterId: shelter.id,
            sourceRef: facility.sourceRef,
            capacity: parsed.data.capacity,
            isVerified: false,
            isAvailable: false,
          },
        },
      });

      return { shelter } as const;
    });

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status },
      );
    }

    return NextResponse.json(
      {
        success: true,
        shelter: result.shelter,
        message:
          "Facility imported as unverified and unavailable. Operator verification is required before activation.",
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[SHELTER_CANDIDATE_POST]", error);

    return NextResponse.json(
      { error: "Unable to register facility." },
      { status: 500 },
    );
  }
}