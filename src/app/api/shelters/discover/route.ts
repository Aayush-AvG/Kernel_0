import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { distanceMeters } from "@/lib/geography/distance";
import { PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS } from "@/lib/geography/constants";
import { discoverFacilitiesNearLocation } from "@/lib/geography/initialize-incident";

const PAGE_SIZE = 5;

const querySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lon: z.coerce.number().finite().min(-180).max(180),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  refresh: z.enum(["0", "1"]).default("0"),
});

function readTag(
  tags: Record<string, unknown>,
  key: string,
) {
  const value = tags[key];
  return typeof value === "string" ? value : null;
}

export async function GET(request: Request) {
  await connection();

  try {
    const url = new URL(request.url);

    const parsed = querySchema.safeParse({
      lat: url.searchParams.get("lat"),
      lon: url.searchParams.get("lon"),
      page: url.searchParams.get("page") ?? "1",
      refresh: url.searchParams.get("refresh") ?? "0",
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Valid coordinates and page number are required.",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const {
      lat,
      lon,
      page: requestedPage,
      refresh,
    } = parsed.data;

    const discovery = await discoverFacilitiesNearLocation(
      lat,
      lon,
      refresh === "1",
    );

    const facilities = discovery.sourceRefs.length
      ? await prisma.geographicFacility.findMany({
          where: {
            sourceRef: {
              in: discovery.sourceRefs,
            },
          },
        })
      : [];

    const nearby = facilities
      .map((facility) => {
        const distance = distanceMeters(
          lat,
          lon,
          facility.latitude,
          facility.longitude,
        );

        const tags =
          facility.tags &&
          typeof facility.tags === "object" &&
          !Array.isArray(facility.tags)
            ? (facility.tags as Record<string, unknown>)
            : {};

        return {
          id: facility.id,
          sourceRef: facility.sourceRef,
          name: facility.name,
          type: facility.facilityType,
          latitude: facility.latitude,
          longitude: facility.longitude,
          operator: facility.operator,
          mappedCapacity: facility.mappedCapacity,
          // Search-origin distance stays server-side for radius filtering and
          // ranking. Never send it to the browser as a personal distance.
          _searchOriginDistanceMeters: distance,
          source: "OpenStreetMap",
          lastSeenAt: facility.lastSeenAt.toISOString(),

          openingHours: readTag(tags, "opening_hours"),
          access: readTag(tags, "access"),

          // OSM discovery does not prove that a facility is open
          // or that it has current beds available.
          availabilityStatus: "UNVERIFIED" as const,
        };
      })
      .filter(
        (facility) =>
          facility._searchOriginDistanceMeters <= PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS,
      )
      .sort(
        (a, b) =>
          a._searchOriginDistanceMeters - b._searchOriginDistanceMeters ||
          a.name.localeCompare(b.name),
      );

    const total = nearby.length;
    const totalPages = Math.ceil(total / PAGE_SIZE);
    const page =
      totalPages === 0
        ? 1
        : Math.min(requestedPage, totalPages);

    // Strip the private search-origin metric from the client payload.
    // Personal distance is always calculated in the browser from an
    // explicitly enabled device-location fix, never from this search point.
    const stripSearchDistance = (facility: (typeof nearby)[number]) => {
      const publicFacility = { ...facility };
      delete (publicFacility as Partial<typeof facility>)._searchOriginDistanceMeters;
      return publicFacility;
    };

    const results = nearby
      .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
      .map(stripSearchDistance);

    // The card list is paginated, but the map needs a wider set so its
    // indicators do not disappear when the user changes result pages.
    const mapResults = nearby.map(stripSearchDistance);

    return NextResponse.json(
      {
        results,
        mapResults,
        searchLocation: {
          latitude: lat,
          longitude: lon,
          purpose: "facility discovery only",
        },
        radiusMeters: PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS,
        source: "OpenStreetMap",

        pagination: {
          page,
          pageSize: PAGE_SIZE,
          total,
          totalPages,
          hasPreviousPage: page > 1,
          hasNextPage: page < totalPages,
        },

           discovery: {
          cached: discovery.cached,
          stale: discovery.stale,
          providerUnavailable: discovery.providerUnavailable,
          // Provider names and raw errors are internal diagnostics.
          providerMessage: null,
          fetchedAt: discovery.fetchedAt,
        },
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
  console.error("[PUBLIC_SHELTER_DISCOVERY]", error);

  return NextResponse.json(
    {
      error:
        "Shelter discovery is temporarily unavailable. Please try again shortly.",
    },
    { status: 503 },
  );
}
}