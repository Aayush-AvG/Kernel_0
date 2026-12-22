/*
  Warnings:

  - A unique constraint covering the columns `[incidentId,source,sourceRef]` on the table `Shelter` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Incident" ADD COLUMN     "boundsEast" DOUBLE PRECISION,
ADD COLUMN     "boundsNorth" DOUBLE PRECISION,
ADD COLUMN     "boundsSouth" DOUBLE PRECISION,
ADD COLUMN     "boundsWest" DOUBLE PRECISION,
ADD COLUMN     "centerLatitude" DOUBLE PRECISION,
ADD COLUMN     "centerLongitude" DOUBLE PRECISION,
ADD COLUMN     "city" TEXT,
ADD COLUMN     "countryCode" TEXT,
ADD COLUMN     "countryName" TEXT,
ADD COLUMN     "region" TEXT;

-- AlterTable
ALTER TABLE "Shelter" ADD COLUMN     "isVerified" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "sourceRef" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Shelter_incidentId_source_sourceRef_key" ON "Shelter"("incidentId", "source", "sourceRef");
