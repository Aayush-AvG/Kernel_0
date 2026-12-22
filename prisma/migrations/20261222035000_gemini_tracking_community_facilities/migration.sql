ALTER TABLE "Shelter" ADD COLUMN "facilityType" TEXT NOT NULL DEFAULT 'Shelter';

CREATE TABLE "RouteTrackingSession" (
  "id" TEXT NOT NULL,
  "incidentId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastLatitude" DOUBLE PRECISION,
  "lastLongitude" DOUBLE PRECISION,
  "accuracyMeters" DOUBLE PRECISION,
  "lastSeenAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "RouteTrackingSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RouteTrackingSession_tokenHash_key" ON "RouteTrackingSession"("tokenHash");
CREATE INDEX "RouteTrackingSession_incidentId_status_idx" ON "RouteTrackingSession"("incidentId", "status");
CREATE INDEX "RouteTrackingSession_assignmentId_status_idx" ON "RouteTrackingSession"("assignmentId", "status");
CREATE INDEX "RouteTrackingSession_expiresAt_idx" ON "RouteTrackingSession"("expiresAt");
ALTER TABLE "RouteTrackingSession" ADD CONSTRAINT "RouteTrackingSession_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RouteTrackingSession" ADD CONSTRAINT "RouteTrackingSession_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "Assignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "FacilityUpdateSuggestion" (
  "id" TEXT NOT NULL,
  "sourceRef" TEXT NOT NULL,
  "facilityName" TEXT NOT NULL,
  "suggestedCapacity" INTEGER,
  "suggestedOpeningHours" TEXT,
  "suggestedPhone" TEXT,
  "suggestedStatus" TEXT,
  "notes" TEXT NOT NULL,
  "contributorName" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewNote" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "FacilityUpdateSuggestion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "FacilityUpdateSuggestion_sourceRef_status_createdAt_idx" ON "FacilityUpdateSuggestion"("sourceRef", "status", "createdAt");
CREATE INDEX "FacilityUpdateSuggestion_status_createdAt_idx" ON "FacilityUpdateSuggestion"("status", "createdAt");
