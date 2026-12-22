import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

const CACHE_PREFIX = "kernel0:global-facilities:v2:";
const TILE_CACHE_SECONDS = 60 * 60 * 12;
const MAX_TILES_PER_REQUEST = 24;
const MAX_FACILITIES_PER_REQUEST = 2500;

const TILE_PATTERN = /^(\d{1,2})\/(\d+)\/(\d+)$/;

type TileBounds = {
  key: string;
  z: number;
  x: number;
  y: number;
  west: number;
  south: number;
  east: number;
  north: number;
};

type TileFacility = {
  kind: "facility";
  tile: string;
  sourceRef: string;
  name: string;
  facilityType: string;
  latitude: number;
  longitude: number;
  operator: string | null;
  mappedCapacity: string | null;
  openingHours: string | null;
  access: string | null;
  communityUpdate: null | {
    suggestedCapacity: number | null;
    suggestedOpeningHours: string | null;
    suggestedPhone: string | null;
    suggestedStatus: string | null;
    notes: string;
    reviewedAt: string | null;
  };
  availability: string;
};

type TileCluster = {
  kind: "cluster";
  tile: string;
  id: string;
  latitude: number;
  longitude: number;
  count: number;
  healthcare: number;
  potentialShelters: number;
};

type MapResponse = {
  zoom: number;
  mode: "clusters" | "facilities";
  items: Array<TileCluster | TileFacility>;
  count: number;
  truncated: boolean;
  fetchedAt: string;
  source: string;
};

type ClusterRow = {
  x: number;
  y: number;
  latitude: number;
  longitude: number;
  count: number;
  healthcare: number;
  potentialShelters: number;
};

type FacilityRow = {
  tile: string;
  sourceRef: string;
  name: string;
  facilityType: string;
  latitude: number;
  longitude: number;
  operator: string | null;
  mappedCapacity: string | null;
  tags: Prisma.JsonValue;
};

function tileBounds(key: string): TileBounds | null {
  const match = key.match(TILE_PATTERN);
  if (!match) return null;

  const z = Number(match[1]);
  const x = Number(match[2]);
  const y = Number(match[3]);
  if (
    !Number.isInteger(z) || z < 2 || z > 18 ||
    !Number.isInteger(x) || !Number.isInteger(y) ||
    x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z
  ) return null;

  const count = 2 ** z;
  const longitude = (tileX: number) => (tileX / count) * 360 - 180;
  const latitude = (tileY: number) => {
    const mercator = Math.PI * (1 - (2 * tileY) / count);
    return (Math.atan(Math.sinh(mercator)) * 180) / Math.PI;
  };

  return {
    key,
    z,
    x,
    y,
    west: longitude(x),
    east: longitude(x + 1),
    north: latitude(y),
    south: latitude(y + 1),
  };
}

function readTag(tags: Prisma.JsonValue, key: string): string | null {
  if (!tags || typeof tags !== "object" || Array.isArray(tags)) return null;
  const value = (tags as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}

function stableHash(value: string) {
  return createHash("sha1").update(value).digest("hex").slice(0, 20);
}

export async function POST(request: Request) {
  let body: { tiles?: unknown };
  try {
    body = await request.json() as { tiles?: unknown };
  } catch {
    return NextResponse.json({ error: "A valid tile request body is required." }, { status: 400 });
  }

  if (
    !Array.isArray(body.tiles) ||
    body.tiles.length === 0 ||
    body.tiles.length > MAX_TILES_PER_REQUEST ||
    !body.tiles.every((value) => typeof value === "string")
  ) {
    return NextResponse.json(
      { error: `Provide between 1 and ${MAX_TILES_PER_REQUEST} valid map tiles.` },
      { status: 400 },
    );
  }

  const requestedKeys = [...new Set(body.tiles as string[])].sort();
  const bounds = requestedKeys.map(tileBounds);
  if (bounds.some((value) => value === null)) {
    return NextResponse.json({ error: "One or more map tile coordinates are invalid." }, { status: 400 });
  }

  const validBounds = bounds as TileBounds[];
  const zooms = new Set(validBounds.map((tile) => tile.z));
  if (zooms.size !== 1) {
    return NextResponse.json({ error: "All requested tiles must use the same zoom level." }, { status: 400 });
  }

  const zoom = validBounds[0].z;
  const signature = requestedKeys.join("|");
  const cacheKey = `${CACHE_PREFIX}${zoom}:${stableHash(signature)}`;
  const now = new Date();

  try {
    const cached = await prisma.geographicCache.findUnique({
      where: { cacheKey },
      select: { payload: true, expiresAt: true },
    });
    if (cached?.expiresAt && cached.expiresAt > now) {
      return NextResponse.json(cached.payload, {
        headers: {
          "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=3600",
          "X-Kernel0-Map-Cache": "HIT",
        },
      });
    }
  } catch (error) {
    console.error("[GLOBAL_TILE_CACHE_READ]", error);
  }

  const fetchedAt = new Date().toISOString();
  let payload: MapResponse;

  try {
    if (zoom <= 8) {
      const tileConditions = Prisma.join(
        validBounds.map((tile) => Prisma.sql`("x" = ${tile.x} AND "y" = ${tile.y})`),
        " OR ",
      );
      const rows = await prisma.$queryRaw<ClusterRow[]>(Prisma.sql`
        SELECT
          "x", "y", "latitude", "longitude",
          "totalCount" AS count,
          "healthcareCount" AS healthcare,
          "potentialShelterCount" AS "potentialShelters"
        FROM "GeographicFacilityCluster"
        WHERE "zoom" = ${zoom}
          AND (${tileConditions})
        ORDER BY "totalCount" DESC
        LIMIT 1800
      `);

      const items: TileCluster[] = rows.map((row) => ({
        kind: "cluster",
        tile: `${zoom}/${row.x}/${row.y}`,
        id: `${zoom}/${row.x}/${row.y}`,
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
        count: Number(row.count),
        healthcare: Number(row.healthcare),
        potentialShelters: Number(row.potentialShelters),
      }));

      payload = {
        zoom,
        mode: "clusters",
        items,
        count: items.reduce((sum, item) => sum + item.count, 0),
        truncated: rows.length >= 1800,
        fetchedAt,
        source: "Kernel0 precomputed global facility index",
      };
    } else {
      const requestedTileValues = Prisma.join(
        validBounds.map((tile) => Prisma.sql`(
          ${tile.key}::text,
          ${tile.west}::double precision,
          ${tile.south}::double precision,
          ${tile.east}::double precision,
          ${tile.north}::double precision,
          ST_MakeEnvelope(${tile.west}, ${tile.south}, ${tile.east}, ${tile.north}, 4326)::geography
        )`),
      );
      const rows = await prisma.$queryRaw<FacilityRow[]>(Prisma.sql`
        WITH requested_tiles("tile", "west", "south", "east", "north", "bounds") AS (
          VALUES ${requestedTileValues}
        ), visible AS (
          SELECT DISTINCT ON (requested_tiles."tile", facility."sourceRef")
            requested_tiles."tile",
            facility."sourceRef", facility."name", facility."facilityType",
            facility."latitude", facility."longitude", facility."operator",
            facility."mappedCapacity", facility."tags"
          FROM "GeographicFacility" AS facility
          JOIN requested_tiles
            ON facility."location" && requested_tiles."bounds"
           AND ST_Intersects(facility."location", requested_tiles."bounds")
           AND facility."longitude" >= requested_tiles."west"
           AND facility."longitude" < requested_tiles."east"
           AND facility."latitude" >= requested_tiles."south"
           AND facility."latitude" < requested_tiles."north"
          ORDER BY requested_tiles."tile", facility."sourceRef"
        )
        SELECT *
        FROM visible
        ORDER BY
          CASE WHEN "facilityType" ILIKE '%hospital%' THEN 0
               WHEN "facilityType" ILIKE '%health%' OR "facilityType" ILIKE '%clinic%' THEN 1
               ELSE 2 END,
          "name" ASC
        LIMIT ${MAX_FACILITIES_PER_REQUEST + 1}
      `);

      const truncated = rows.length > MAX_FACILITIES_PER_REQUEST;
      const visibleRows = rows.slice(0, MAX_FACILITIES_PER_REQUEST);
      const refs = visibleRows.map((row) => row.sourceRef);
      let suggestions: Array<{
        sourceRef: string;
        suggestedCapacity: number | null;
        suggestedOpeningHours: string | null;
        suggestedPhone: string | null;
        suggestedStatus: string | null;
        notes: string;
        reviewedAt: Date | null;
      }> = [];

      if (refs.length) {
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
          console.error("[GLOBAL_TILE_APPROVED_UPDATES]", error);
        }
      }

      const approvedByRef = new Map<string, (typeof suggestions)[number]>();
      for (const suggestion of suggestions) {
        if (!approvedByRef.has(suggestion.sourceRef)) {
          approvedByRef.set(suggestion.sourceRef, suggestion);
        }
      }

      const items: TileFacility[] = visibleRows.map((row) => {
        const update = approvedByRef.get(row.sourceRef) ?? null;
        return {
          kind: "facility",
          tile: row.tile,
          sourceRef: row.sourceRef,
          name: row.name,
          facilityType: row.facilityType,
          latitude: row.latitude,
          longitude: row.longitude,
          operator: row.operator,
          mappedCapacity: row.mappedCapacity,
          openingHours: update?.suggestedOpeningHours ?? readTag(row.tags, "opening_hours"),
          access: readTag(row.tags, "access"),
          communityUpdate: update
            ? {
                suggestedCapacity: update.suggestedCapacity,
                suggestedOpeningHours: update.suggestedOpeningHours,
                suggestedPhone: update.suggestedPhone,
                suggestedStatus: update.suggestedStatus,
                notes: update.notes,
                reviewedAt: update.reviewedAt?.toISOString() ?? null,
              }
            : null,
          availability: update?.suggestedStatus ?? "UNVERIFIED",
        };
      });

      payload = {
        zoom,
        mode: "facilities",
        items,
        count: items.length,
        truncated,
        fetchedAt,
        source: "Kernel0 global facility index",
      };
    }

    const allBounds = {
      south: Math.min(...validBounds.map((tile) => tile.south)),
      west: Math.min(...validBounds.map((tile) => tile.west)),
      north: Math.max(...validBounds.map((tile) => tile.north)),
      east: Math.max(...validBounds.map((tile) => tile.east)),
    };

    try {
      await prisma.geographicCache.upsert({
        where: { cacheKey },
        create: {
          cacheKey,
          kind: "FACILITIES",
          boundsSouth: allBounds.south,
          boundsWest: allBounds.west,
          boundsNorth: allBounds.north,
          boundsEast: allBounds.east,
          payload: payload as unknown as Prisma.InputJsonValue,
          fetchedAt: now,
          expiresAt: new Date(Date.now() + TILE_CACHE_SECONDS * 1000),
        },
        update: {
          kind: "FACILITIES",
          boundsSouth: allBounds.south,
          boundsWest: allBounds.west,
          boundsNorth: allBounds.north,
          boundsEast: allBounds.east,
          payload: payload as unknown as Prisma.InputJsonValue,
          fetchedAt: now,
          expiresAt: new Date(Date.now() + TILE_CACHE_SECONDS * 1000),
        },
      });
    } catch (error) {
      console.error("[GLOBAL_TILE_CACHE_WRITE]", error);
    }

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, max-age=0, s-maxage=300, stale-while-revalidate=3600",
        "X-Kernel0-Map-Cache": "MISS",
      },
    });
  } catch (error) {
    console.error("[GLOBAL_TILE_QUERY]", error);
    return NextResponse.json(
      {
        error: "Map data could not be loaded. Please refresh the map or zoom into a smaller area.",
      },
      { status: 503 },
    );
  }
}
