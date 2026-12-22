import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { facilityType } from "@/lib/geography/osm-facility-types";


const bboxSchema = z.object({
  south: z.coerce.number().finite().min(-90).max(90),
  west: z.coerce.number().finite().min(-180).max(180),
  north: z.coerce.number().finite().min(-90).max(90),
  east: z.coerce.number().finite().min(-180).max(180),
});

type OverpassElement = {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

type MapFacility = {
  sourceRef: string;
  name: string;
  facilityType: string;
  latitude: number;
  longitude: number;
  operator: string | null;
  mappedCapacity: string | null;
  openingHours: string | null;
  access: string | null;
  tags?: Record<string, string>;
};

function readTag(tags: unknown, key: string): string | null {
  if (!tags || typeof tags !== "object" || Array.isArray(tags)) return null;
  const value = (tags as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = bboxSchema.safeParse({
    south: url.searchParams.get("south"),
    west: url.searchParams.get("west"),
    north: url.searchParams.get("north"),
    east: url.searchParams.get("east"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "A valid map viewport is required." },
      { status: 400 },
    );
  }

  const { south, west, north, east } = parsed.data;
  const latSpan = north - south;
  const lonSpan = east - west;
  const viewportArea = latSpan * lonSpan;

 if (
  south >= north ||
  west >= east ||
  latSpan > 35 ||
  lonSpan > 35 ||
  viewportArea > 700
) {
    return NextResponse.json(
      { error: "Zoom in to a smaller map area before loading facilities." },
      { status: 413 },
    );
  }

 const bbox = `${south},${west},${north},${east}`;

const query = `
[out:json][timeout:22];
(
  // Every object with a healthcare classification.
  nwr(${bbox})["healthcare"];

  // Medical amenities and potential public shelter locations.
  nwr(${bbox})["amenity"~"^(hospital|clinic|doctors|health_post|health_centre|health_center|dentist|shelter|school|community_centre|place_of_worship|townhall|public_building)$"];
  nwr(${bbox})["leisure"~"^(sports_centre|sports_hall)$"];
  nwr(${bbox})["building"="public"];

  // Emergency shelter and assembly-point records.
  nwr(${bbox})["emergency"~"^(shelter|assembly_point)$"];

  // Social shelters.
  nwr(${bbox})["social_facility"="shelter"];
);
out center tags 3000;
`;

const endpoints = [
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

  let liveElements: OverpassElement[] | null = null;
  let providerError = "Live OpenStreetMap data is temporarily unavailable.";

  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": "Kernel0-Emergency-Operations/1.0",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(22000),
        cache: "no-store",
      });

      if (!response.ok) {
        providerError = `OpenStreetMap data service returned ${response.status}.`;
        continue;
      }

      const payload = (await response.json()) as { elements?: OverpassElement[] };
      if (!Array.isArray(payload.elements)) {
        providerError = "OpenStreetMap returned an unreadable map response.";
        continue;
      }

      liveElements = payload.elements;
      break;
    } catch (error) {
      providerError =
        error instanceof Error
          ? error.message
          : "Live OpenStreetMap data is temporarily unavailable.";
    }
  }

  if (liveElements === null) {
    console.error("[GLOBAL_SHELTERS_LIVE_DISCOVERY]", providerError);
  }

  const liveFacilities: MapFacility[] = (liveElements ?? []).flatMap((element) => {
  const tags = element.tags ?? {};
  const latitude = element.lat ?? element.center?.lat;
  const longitude = element.lon ?? element.center?.lon;

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude! < south ||
    latitude! > north ||
    longitude! < west ||
    longitude! > east
  ) {
    return [];
  }

  return [
    {
      sourceRef: `${element.type}/${element.id}`,
      name:
        tags.name?.trim() ||
        tags.amenity ||
        tags.healthcare ||
        "Unnamed mapped facility",
      facilityType: facilityType(tags),
      latitude: latitude!,
      longitude: longitude!,
      operator: tags.operator ?? null,
      mappedCapacity: tags.capacity ?? null,
      openingHours: tags.opening_hours ?? null,
      access: tags.access ?? null,
      tags,
    },
  ];
});

// Persist discoveries so subsequent viewports can reuse known map records.
if (liveFacilities.length > 0) {
  const fetchedAt = new Date();

  const records = liveFacilities.map((facility) => {
    const [osmType, ...osmIdParts] = facility.sourceRef.split("/");

    return {
      sourceRef: facility.sourceRef,
      osmType,
      osmId: osmIdParts.join("/"),
      name: facility.name,
      facilityType: facility.facilityType,
      latitude: facility.latitude,
      longitude: facility.longitude,
      operator: facility.operator,
      mappedCapacity: facility.mappedCapacity,
      tags: facility.tags ?? {},
      lastSeenAt: fetchedAt,
    };
  });

  try {
    await prisma.geographicFacility.createMany({
      data: records,
      skipDuplicates: true,
    });

    await prisma.geographicFacility.updateMany({
      where: {
        sourceRef: {
          in: records.map((record) => record.sourceRef),
        },
      },
      data: {
        lastSeenAt: fetchedAt,
      },
    });
  } catch (error) {
    console.error(
      "[GLOBAL_SHELTERS_CACHE_WRITE]",
      error,
    );
  }
}

  let savedFacilities: MapFacility[] = [];
  try {
    const saved = await prisma.geographicFacility.findMany({
      where: {
        latitude: { gte: south, lte: north },
        longitude: { gte: west, lte: east },
      },
      orderBy: { lastSeenAt: "desc" },
      take: 5000,
      select: {
        sourceRef: true,
        name: true,
        facilityType: true,
        latitude: true,
        longitude: true,
        operator: true,
        mappedCapacity: true,
        tags: true,
      },
    });

    savedFacilities = saved.map((record) => ({
      sourceRef: record.sourceRef,
      name: record.name,
      facilityType: record.facilityType,
      latitude: record.latitude,
      longitude: record.longitude,
      operator: record.operator,
      mappedCapacity: record.mappedCapacity,
      openingHours: readTag(record.tags, "opening_hours"),
      access: readTag(record.tags, "access"),
    }));
  } catch (error) {
    console.error("[GLOBAL_SHELTERS_CACHE_READ]", error);
  }

  const bySourceRef = new Map<string, MapFacility>();
  for (const facility of savedFacilities) bySourceRef.set(facility.sourceRef, facility);
  // Fresh live data wins over a saved copy with the same OSM reference.
  for (const facility of liveFacilities) bySourceRef.set(facility.sourceRef, facility);
  const facilities = [...bySourceRef.values()];
  const refs = facilities.map((facility) => facility.sourceRef);

  let suggestions: Array<{
    sourceRef: string;
    suggestedCapacity: number | null;
    suggestedOpeningHours: string | null;
    suggestedPhone: string | null;
    suggestedStatus: string | null;
    notes: string;
    reviewedAt: Date | null;
  }> = [];

  if (refs.length > 0) {
    try {
      suggestions = await prisma.facilityUpdateSuggestion.findMany({
        where: { sourceRef: { in: refs }, status: "APPROVED" },
        orderBy: { reviewedAt: "desc" },
        select: {
          sourceRef: true,
          suggestedCapacity: true,
          suggestedOpeningHours: true,
          suggestedPhone: true,
          suggestedStatus: true,
          notes: true,
          reviewedAt: true,
        },
      });
    } catch (error) {
      console.error("[GLOBAL_SHELTERS_APPROVED_UPDATES]", error);
    }
  }

  const approvedByRef = new Map<string, (typeof suggestions)[number]>();
  for (const suggestion of suggestions) {
    if (!approvedByRef.has(suggestion.sourceRef)) {
      approvedByRef.set(suggestion.sourceRef, suggestion);
    }
  }

  return NextResponse.json(
    {
      facilities: facilities.map((facility) => {
        const update = approvedByRef.get(facility.sourceRef) ?? null;
        return {
          ...facility,
          communityUpdate: update,
          availability: update?.suggestedStatus ?? "UNVERIFIED",
        };
      }),
      count: facilities.length,
      fetchedAt: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "public, max-age=45, stale-while-revalidate=90" } },
  );
}
