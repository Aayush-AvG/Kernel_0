CREATE TYPE "FieldReportStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

CREATE TABLE "FieldReport" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT,
  "title" TEXT NOT NULL,
  "reportType" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "reporterName" TEXT,
  "reporterContact" TEXT,
  "locationText" TEXT NOT NULL,
  "countryCode" TEXT,
  "countryName" TEXT,
  "region" TEXT,
  "city" TEXT,
  "latitude" DOUBLE PRECISION NOT NULL,
  "longitude" DOUBLE PRECISION NOT NULL,
  "severity" INTEGER NOT NULL DEFAULT 3,
  "status" "FieldReportStatus" NOT NULL DEFAULT 'PENDING',
  "reviewNotes" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FieldReport_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "FieldReportEvent" (
  "id" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FieldReportEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FieldReport_status_createdAt_idx" ON "FieldReport"("status", "createdAt");
CREATE INDEX "FieldReport_incidentId_idx" ON "FieldReport"("incidentId");
CREATE INDEX "FieldReport_latitude_longitude_idx" ON "FieldReport"("latitude", "longitude");
CREATE INDEX "FieldReportEvent_reportId_createdAt_idx" ON "FieldReportEvent"("reportId", "createdAt");

ALTER TABLE "FieldReport"
  ADD CONSTRAINT "FieldReport_incidentId_fkey"
  FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "FieldReportEvent"
  ADD CONSTRAINT "FieldReportEvent_reportId_fkey"
  FOREIGN KEY ("reportId") REFERENCES "FieldReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
