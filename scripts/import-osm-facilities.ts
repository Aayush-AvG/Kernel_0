import { config as loadEnv } from "dotenv";
import { execFileSync } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import {
  facilityType,
  isPotentialFacility,
  type OSMFacilityTags,
} from "../src/lib/geography/osm-facility-types";

loadEnv({ path: ".env.local" });
loadEnv();

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  throw new Error("DATABASE_URL is missing. Add it to .env.local before importing.");
}

const adapter = new PrismaNeon({ connectionString: DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const FILTER_EXPRESSIONS = [
  "nwr/healthcare",
  "nwr/amenity=hospital,clinic,doctors,health_post,health_centre,health_center,dentist,pharmacy,blood_bank,laboratory,physiotherapist,optometrist,shelter,school,community_centre",
  "nwr/emergency=shelter,assembly_point",
  "nwr/social_facility=shelter",
];

const TAG_KEYS = [
  "name",
  "name:en",
  "amenity",
  "healthcare",
  "emergency",
  "social_facility",
  "operator",
  "capacity",
  "opening_hours",
  "phone",
  "contact:phone",
  "access",
  "wheelchair",
  "website",
  "healthcare:speciality",
  "emergency:phone",
  "addr:city",
  "addr:country",
  "addr:street",
  "addr:housenumber",
  "addr:postcode",
];

const BATCH_SIZE = 1000;

type Position = [number, number];
type GeoGeometry =
  | { type: "Point"; coordinates: Position }
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] }
  | { type: string; coordinates?: unknown };

type GeoFeature = {
  type?: string;
  id?: string | number;
  geometry?: GeoGeometry | null;
  properties?: Record<string, unknown> | null;
};

type ImportRecord = {
  sourceRef: string;
  osmType: string;
  osmId: string;
  name: string;
  facilityType: string;
  latitude: number;
  longitude: number;
  operator: string | null;
  mappedCapacity: string | null;
  tags: OSMFacilityTags;
};

function parseTags(properties: Record<string, unknown> | null | undefined): OSMFacilityTags {
  const result: OSMFacilityTags = {};
  if (!properties) return result;

  for (const key of TAG_KEYS) {
    const value = properties[key];
    if (typeof value === "string" && value.trim()) {
      result[key] = value.trim();
    } else if (typeof value === "number" || typeof value === "boolean") {
      result[key] = String(value);
    }
  }

  return result;
}

function ringCentroid(ring: Position[]): { x: number; y: number; weight: number } | null {
  if (ring.length < 3) return null;

  let twiceArea = 0;
  let xSum = 0;
  let ySum = 0;

  for (let index = 0; index < ring.length; index += 1) {
    const current = ring[index];
    const next = ring[(index + 1) % ring.length];
    const cross = current[0] * next[1] - next[0] * current[1];
    twiceArea += cross;
    xSum += (current[0] + next[0]) * cross;
    ySum += (current[1] + next[1]) * cross;
  }

  if (Math.abs(twiceArea) < 1e-12) {
    const usable = ring.filter(
      (point) => Number.isFinite(point[0]) && Number.isFinite(point[1]),
    );
    if (!usable.length) return null;
    return {
      x: usable.reduce((sum, point) => sum + point[0], 0) / usable.length,
      y: usable.reduce((sum, point) => sum + point[1], 0) / usable.length,
      weight: 1,
    };
  }

  return {
    x: xSum / (3 * twiceArea),
    y: ySum / (3 * twiceArea),
    weight: Math.abs(twiceArea / 2),
  };
}

function getRepresentativePoint(geometry: GeoGeometry | null | undefined): Position | null {
  if (!geometry || !geometry.coordinates) return null;

  if (geometry.type === "Point") {
    const point = geometry.coordinates as Position;
    return point.length >= 2 && point.every(Number.isFinite) ? point : null;
  }

  const polygons: Position[][][] =
    geometry.type === "Polygon"
      ? [geometry.coordinates as Position[][]]
      : geometry.type === "MultiPolygon"
        ? (geometry.coordinates as Position[][][])
        : [];

  const centroids = polygons
    .map((polygon) => ringCentroid(polygon[0] ?? []))
    .filter((point): point is NonNullable<typeof point> => point !== null);

  if (!centroids.length) return null;

  const totalWeight = centroids.reduce((sum, point) => sum + point.weight, 0);
  if (!totalWeight) return null;

  const longitude = centroids.reduce((sum, point) => sum + point.x * point.weight, 0) / totalWeight;
  const latitude = centroids.reduce((sum, point) => sum + point.y * point.weight, 0) / totalWeight;

  return Number.isFinite(longitude) && Number.isFinite(latitude)
    ? [longitude, latitude]
    : null;
}

function toImportRecord(feature: GeoFeature): ImportRecord | null {
  const properties = feature.properties ?? {};
  const osmTypeValue = properties["@type"];
  const osmIdValue = properties["@id"];
  const osmType = typeof osmTypeValue === "string" ? osmTypeValue : "";
  const osmId = typeof osmIdValue === "number" || typeof osmIdValue === "string"
    ? String(osmIdValue)
    : "";
  if (!(["node", "way", "relation"] as string[]).includes(osmType) || !/^\d+$/.test(osmId)) {
    return null;
  }

  const tags = parseTags(properties);
  if (!isPotentialFacility(tags)) return null;

  const point = getRepresentativePoint(feature.geometry);
  if (!point) return null;

  const [longitude, latitude] = point;
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const name =
    tags.name?.trim() ||
    tags["name:en"]?.trim() ||
    tags.amenity ||
    tags.healthcare ||
    tags.emergency ||
    "Unnamed mapped facility";

  return {
    sourceRef: `${osmType}/${osmId}`,
    osmType,
    osmId,
    name,
    facilityType: facilityType(tags),
    latitude,
    longitude,
    operator: tags.operator ?? null,
    mappedCapacity: tags.capacity ?? null,
    tags,
  };
}

async function downloadIfUrl(input: string, directory: string): Promise<string> {
  if (!/^https?:\/\//i.test(input)) return resolve(input);

  const filename = basename(new URL(input).pathname) || "region.osm.pbf";
  const destination = join(directory, filename);
  console.log(`Downloading ${input}`);

  const response = await fetch(input, { signal: AbortSignal.timeout(30 * 60 * 1000) });
  if (!response.ok || !response.body) {
    throw new Error(`Unable to download extract (${response.status}).`);
  }

  const total = Number(response.headers.get("content-length") ?? 0);
  let received = 0;
const reader = response.body.getReader();

const readable = Readable.from(
  (async function* (): AsyncGenerator<Buffer> {
    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) break;

        yield Buffer.from(value);
      }
    } finally {
      reader.releaseLock();
    }
  })(),
);
  readable.on("data", (chunk: Buffer) => {
    received += chunk.length;
    if (total > 0 && received % (64 * 1024 * 1024) < chunk.length) {
      process.stdout.write(`\rDownloaded ${(received / 1024 ** 3).toFixed(2)} / ${(total / 1024 ** 3).toFixed(2)} GiB`);
    }
  });
  await pipeline(readable, createWriteStream(destination));
  process.stdout.write("\n");
  return destination;
}

async function flushBatch(batch: ImportRecord[]): Promise<void> {
  if (!batch.length) return;
  const now = new Date();

  const rows = batch.map((record) => Prisma.sql`(
    ${record.sourceRef},
    ${record.osmType},
    ${record.osmId},
    ${record.name},
    ${record.facilityType},
    ${record.latitude},
    ${record.longitude},
    ${record.operator},
    ${record.mappedCapacity},
    ${JSON.stringify(record.tags)}::jsonb,
    ${now},
    ${now},
    ${now}
  )`);

  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO "GeographicFacility" (
      "sourceRef", "osmType", "osmId", "name", "facilityType",
      "latitude", "longitude", "operator", "mappedCapacity", "tags",
      "lastSeenAt", "createdAt", "updatedAt"
    )
    VALUES ${Prisma.join(rows)}
    ON CONFLICT ("sourceRef") DO UPDATE SET
      "osmType" = EXCLUDED."osmType",
      "osmId" = EXCLUDED."osmId",
      "name" = EXCLUDED."name",
      "facilityType" = EXCLUDED."facilityType",
      "latitude" = EXCLUDED."latitude",
      "longitude" = EXCLUDED."longitude",
      "operator" = EXCLUDED."operator",
      "mappedCapacity" = EXCLUDED."mappedCapacity",
      "tags" = EXCLUDED."tags",
      "lastSeenAt" = EXCLUDED."lastSeenAt",
      "updatedAt" = EXCLUDED."updatedAt"
  `);
}

async function rebuildGlobalFacilityClusters(): Promise<void> {
  console.log("Rebuilding precomputed global map clusters (zoom 2–8)…");
  const refreshedAt = new Date();

  await prisma.$executeRaw(Prisma.sql`
    WITH facility_zoom AS MATERIALIZED (
      SELECT
        zooms.zoom::int AS zoom,
        LEAST(
          (POWER(2.0, zooms.zoom) - 1)::int,
          GREATEST(
            0,
            FLOOR(((facility."longitude" + 180.0) / 360.0) * POWER(2.0, zooms.zoom))::int
          )
        ) AS x,
        LEAST(
          (POWER(2.0, zooms.zoom) - 1)::int,
          GREATEST(
            0,
            FLOOR(
              ((1.0 - (ASINH(TAN(RADIANS(
                GREATEST(-85.05112878, LEAST(85.05112878, facility."latitude"))
              ))) / PI())) / 2.0) * POWER(2.0, zooms.zoom)
            )::int
          )
        ) AS y,
        facility."latitude" AS latitude,
        facility."longitude" AS longitude,
        facility."facilityType" AS "facilityType"
      FROM "GeographicFacility" AS facility
      CROSS JOIN GENERATE_SERIES(2, 8) AS zooms(zoom)
      WHERE facility."location" IS NOT NULL
    ), grouped AS MATERIALIZED (
      SELECT
        zoom, x, y,
        AVG(latitude)::double precision AS latitude,
        AVG(longitude)::double precision AS longitude,
        COUNT(*)::int AS "totalCount",
        COUNT(*) FILTER (
          WHERE "facilityType" ILIKE '%hospital%'
             OR "facilityType" ILIKE '%clinic%'
             OR "facilityType" ILIKE '%health%'
             OR "facilityType" ILIKE '%doctor%'
             OR "facilityType" ILIKE '%medical%'
             OR "facilityType" ILIKE '%dental%'
        )::int AS "healthcareCount",
        COUNT(*) FILTER (
          WHERE "facilityType" ILIKE '%shelter%'
             OR "facilityType" ILIKE '%assembly%'
             OR "facilityType" ILIKE '%school%'
             OR "facilityType" ILIKE '%community%'
        )::int AS "potentialShelterCount"
      FROM facility_zoom
      GROUP BY zoom, x, y
    ), upserted AS (
      INSERT INTO "GeographicFacilityCluster" (
        "zoom", "x", "y", "latitude", "longitude",
        "totalCount", "healthcareCount", "potentialShelterCount", "refreshedAt"
      )
      SELECT
        zoom, x, y, latitude, longitude,
        "totalCount", "healthcareCount", "potentialShelterCount", ${refreshedAt}
      FROM grouped
      ON CONFLICT ("zoom", "x", "y") DO UPDATE SET
        "latitude" = EXCLUDED."latitude",
        "longitude" = EXCLUDED."longitude",
        "totalCount" = EXCLUDED."totalCount",
        "healthcareCount" = EXCLUDED."healthcareCount",
        "potentialShelterCount" = EXCLUDED."potentialShelterCount",
        "refreshedAt" = EXCLUDED."refreshedAt"
      RETURNING "zoom", "x", "y"
    )
    DELETE FROM "GeographicFacilityCluster" AS existing
    WHERE existing."zoom" BETWEEN 2 AND 8
      AND NOT EXISTS (
        SELECT 1 FROM upserted
        WHERE upserted."zoom" = existing."zoom"
          AND upserted."x" = existing."x"
          AND upserted."y" = existing."y"
      )
  `);

}

async function main() {
  const input = process.argv[2];
  if (!input) {
    throw new Error(
      "Usage: npm run geo:import -- <local.osm.pbf | Geofabrik .osm.pbf URL>",
    );
  }

  const workDirectory = await mkdtemp(join(tmpdir(), "kernel0-geofabrik-"));
  try {
    const pbfPath = await downloadIfUrl(input, workDirectory);
    const filteredPbf = join(workDirectory, "facilities-only.osm.pbf");
    const geoJsonSequence = join(workDirectory, "facilities.geojsonseq");

    console.log("Filtering healthcare and shelter candidates with osmium…");
    execFileSync(
      "osmium",
      [
        "tags-filter",
        "--overwrite",
        "-o",
        filteredPbf,
        pbfPath,
        ...FILTER_EXPRESSIONS,
      ],
      { stdio: "inherit" },
    );

    console.log("Converting filtered OSM objects to GeoJSON sequence…");
    execFileSync(
      "osmium",
      [
        "export",
        "--overwrite",
        "--geometry-types=point,polygon",
        "--attributes=type,id",
        "-f",
        "geojsonseq",
        "-o",
        geoJsonSequence,
        filteredPbf,
      ],
      { stdio: "inherit" },
    );

    // The exported GeoJSONSeq is now the importer input; free the intermediate PBF.
    await rm(filteredPbf, { force: true });

    const lines = createInterface({ input: createReadStream(geoJsonSequence), crlfDelay: Infinity });
    let batch: ImportRecord[] = [];
    let parsed = 0;
    let imported = 0;

    for await (const rawLine of lines) {
      const line = rawLine.replace(/^\u001e/, "").trim();
      if (!line) continue;

      let feature: GeoFeature;
      try {
        feature = JSON.parse(line) as GeoFeature;
      } catch {
        continue;
      }

      parsed += 1;
      const record = toImportRecord(feature);
      if (!record) continue;

      batch.push(record);
      if (batch.length >= BATCH_SIZE) {
        await flushBatch(batch);
        imported += batch.length;
        batch = [];
        if (imported % 4000 === 0) {
          console.log(`Imported or refreshed ${imported.toLocaleString()} facility candidates…`);
        }
      }
    }

    if (batch.length) {
      await flushBatch(batch);
      imported += batch.length;
    }

    await rebuildGlobalFacilityClusters();

    // Remove cached map tiles so the next view reflects the newly imported records.
    await prisma.geographicCache.deleteMany({
      where: { cacheKey: { startsWith: "kernel0:global-facilities:" } },
    });

    console.log(`Finished. Parsed ${parsed.toLocaleString()} OSM features.`);
    console.log(`Imported/refreshed ${imported.toLocaleString()} facility candidates.`);
    console.log("The map now serves these indexed records without querying Overpass.");
  } finally {
    await rm(workDirectory, { recursive: true, force: true });
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
