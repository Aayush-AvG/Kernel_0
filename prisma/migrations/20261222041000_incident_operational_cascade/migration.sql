-- Ensure incident deletion can remove graph/request/allocation dependants
-- without a client-side, row-by-row interactive transaction.
ALTER TABLE "RoadEdge" DROP CONSTRAINT IF EXISTS "RoadEdge_fromNodeId_fkey";
ALTER TABLE "RoadEdge" ADD CONSTRAINT "RoadEdge_fromNodeId_fkey"
  FOREIGN KEY ("fromNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RoadEdge" DROP CONSTRAINT IF EXISTS "RoadEdge_toNodeId_fkey";
ALTER TABLE "RoadEdge" ADD CONSTRAINT "RoadEdge_toNodeId_fkey"
  FOREIGN KEY ("toNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EvacuationRequest" DROP CONSTRAINT IF EXISTS "EvacuationRequest_originNodeId_fkey";
ALTER TABLE "EvacuationRequest" ADD CONSTRAINT "EvacuationRequest_originNodeId_fkey"
  FOREIGN KEY ("originNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Assignment" DROP CONSTRAINT IF EXISTS "Assignment_shelterId_fkey";
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_shelterId_fkey"
  FOREIGN KEY ("shelterId") REFERENCES "Shelter"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "RoadEdge_toNodeId_idx" ON "RoadEdge"("toNodeId");
CREATE INDEX IF NOT EXISTS "EvacuationRequest_originNodeId_idx" ON "EvacuationRequest"("originNodeId");
-- Preserve standalone field reports when their incident is removed.
ALTER TABLE "FieldReport" DROP CONSTRAINT IF EXISTS "FieldReport_incidentId_fkey";
ALTER TABLE "FieldReport" ADD CONSTRAINT "FieldReport_incidentId_fkey"
  FOREIGN KEY ("incidentId") REFERENCES "Incident"("id") ON DELETE SET NULL ON UPDATE CASCADE;
