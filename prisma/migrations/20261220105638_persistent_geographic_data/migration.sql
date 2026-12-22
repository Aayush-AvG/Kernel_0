-- CreateEnum
CREATE TYPE "GeographyImportStatus" AS ENUM ('PENDING', 'RUNNING', 'READY', 'FAILED');

-- CreateEnum
CREATE TYPE "GeographyCacheKind" AS ENUM ('ROAD_NETWORK', 'FACILITIES');

-- AlterTable
ALTER TABLE "Incident" ADD COLUMN     "facilityDiscoveryError" TEXT,
ADD COLUMN     "facilityDiscoveryStatus" "GeographyImportStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "geographyUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "roadNetworkError" TEXT,
ADD COLUMN     "roadNetworkStatus" "GeographyImportStatus" NOT NULL DEFAULT 'PENDING';

-- CreateTable
CREATE TABLE "GeographicCache" (
    "id" TEXT NOT NULL,
    "cacheKey" TEXT NOT NULL,
    "kind" "GeographyCacheKind" NOT NULL,
    "boundsSouth" DOUBLE PRECISION,
    "boundsWest" DOUBLE PRECISION,
    "boundsNorth" DOUBLE PRECISION,
    "boundsEast" DOUBLE PRECISION,
    "payload" JSONB NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeographicCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GeographicFacility" (
    "id" TEXT NOT NULL,
    "sourceRef" TEXT NOT NULL,
    "osmType" TEXT NOT NULL,
    "osmId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "facilityType" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "operator" TEXT,
    "mappedCapacity" TEXT,
    "tags" JSONB NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeographicFacility_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GeographicCache_cacheKey_key" ON "GeographicCache"("cacheKey");

-- CreateIndex
CREATE INDEX "GeographicCache_kind_fetchedAt_idx" ON "GeographicCache"("kind", "fetchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "GeographicFacility_sourceRef_key" ON "GeographicFacility"("sourceRef");

-- CreateIndex
CREATE INDEX "GeographicFacility_latitude_longitude_idx" ON "GeographicFacility"("latitude", "longitude");

-- CreateIndex
CREATE INDEX "GeographicFacility_facilityType_idx" ON "GeographicFacility"("facilityType");
