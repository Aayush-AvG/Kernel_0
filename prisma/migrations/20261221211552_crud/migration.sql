-- DropForeignKey
ALTER TABLE "Assignment" DROP CONSTRAINT "Assignment_shelterId_fkey";

-- DropForeignKey
ALTER TABLE "EvacuationRequest" DROP CONSTRAINT "EvacuationRequest_originNodeId_fkey";

-- DropForeignKey
ALTER TABLE "RoadEdge" DROP CONSTRAINT "RoadEdge_fromNodeId_fkey";

-- DropForeignKey
ALTER TABLE "RoadEdge" DROP CONSTRAINT "RoadEdge_toNodeId_fkey";

-- CreateIndex
CREATE INDEX "EvacuationRequest_originNodeId_idx" ON "EvacuationRequest"("originNodeId");

-- CreateIndex
CREATE INDEX "RoadEdge_toNodeId_idx" ON "RoadEdge"("toNodeId");

-- AddForeignKey
ALTER TABLE "RoadEdge" ADD CONSTRAINT "RoadEdge_fromNodeId_fkey" FOREIGN KEY ("fromNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadEdge" ADD CONSTRAINT "RoadEdge_toNodeId_fkey" FOREIGN KEY ("toNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EvacuationRequest" ADD CONSTRAINT "EvacuationRequest_originNodeId_fkey" FOREIGN KEY ("originNodeId") REFERENCES "RoadNode"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_shelterId_fkey" FOREIGN KEY ("shelterId") REFERENCES "Shelter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
