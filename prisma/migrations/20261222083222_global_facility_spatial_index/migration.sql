-- Spatial indexing for the global facility registry.
-- Neon supports PostGIS; this extension is enabled as part of the migration.
CREATE EXTENSION IF NOT EXISTS postgis;

ALTER TABLE "GeographicFacility"
  ADD COLUMN "location" geography(Point, 4326);

-- Backfill facilities discovered before the spatial column existed.
UPDATE "GeographicFacility"
SET "location" = ST_SetSRID(ST_MakePoint("longitude", "latitude"), 4326)::geography;

CREATE INDEX "GeographicFacility_location_gist_idx"
  ON "GeographicFacility" USING GIST ("location");

-- Keep the spatial point in sync for Prisma writes and bulk imports.
CREATE OR REPLACE FUNCTION kernel0_set_geographic_facility_location()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW."location" := ST_SetSRID(
    ST_MakePoint(NEW."longitude", NEW."latitude"),
    4326
  )::geography;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "GeographicFacility_location_sync_trg"
BEFORE INSERT OR UPDATE OF "latitude", "longitude"
ON "GeographicFacility"
FOR EACH ROW
EXECUTE FUNCTION kernel0_set_geographic_facility_location();


-- Precomputed low-zoom clusters make world/continent views fast without
-- aggregating the entire facility table on every map pan.
CREATE TABLE "GeographicFacilityCluster" (
  "zoom" INTEGER NOT NULL,
  "x" INTEGER NOT NULL,
  "y" INTEGER NOT NULL,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "totalCount" INTEGER NOT NULL,
  "healthcareCount" INTEGER NOT NULL,
  "potentialShelterCount" INTEGER NOT NULL,
  "refreshedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GeographicFacilityCluster_pkey" PRIMARY KEY ("zoom", "x", "y")
);
