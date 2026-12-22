import { config } from "dotenv";
config({ path: ".env" });

async function main() {
  const { prisma } = await import("./src/lib/prisma");

  const incidentId = "incident-kathmandu-001";

  const [request, shelters, nodeCount, edgeCount] =
    await Promise.all([
      prisma.evacuationRequest.findFirst({
        where: {
          incidentId,
          id: "request-003",
        },
        include: {
          originNode: true,
        },
      }),

      prisma.shelter.findMany({
        where: { incidentId },
      }),

      prisma.roadNode.count({ where: { incidentId } }),
      prisma.roadEdge.count({ where: { incidentId } }),
    ]);

  const nearest = async (latitude: number, longitude: number) => {
    const nodes = await prisma.roadNode.findMany({
      where: { incidentId },
      select: {
        id: true,
        latitude: true,
        longitude: true,
      },
    });

    return nodes
      .map((node) => {
        const dLat = (node.latitude - latitude) * 111320;
        const dLon =
          (node.longitude - longitude) *
          111320 *
          Math.cos((latitude * Math.PI) / 180);

        return {
          id: node.id,
          distanceMeters: Math.round(
            Math.sqrt(dLat * dLat + dLon * dLon),
          ),
        };
      })
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 3);
  };

  console.log("NETWORK:", { nodeCount, edgeCount });

  console.log(
    "REQUEST:",
    request
      ? {
          id: request.id,
          originNodeId: request.originNodeId,
          originNode: request.originNode
            ? {
                id: request.originNode.id,
                latitude: request.originNode.latitude,
                longitude: request.originNode.longitude,
              }
            : null,
          people: request.people,
          priority: request.priority,
          status: request.status,
        }
      : null,
  );

  if (request?.originNode) {
    console.log(
      "REQUEST NEAREST OSM NODES:",
      await nearest(
        request.originNode.latitude,
        request.originNode.longitude,
      ),
    );
  }

  for (const shelter of shelters) {
    console.log("SHELTER:", {
      id: shelter.id,
      name: shelter.name,
      capacity: shelter.capacity,
      occupied: shelter.occupied,
      available: shelter.isAvailable,
      nearestNodes: await nearest(
        shelter.latitude,
        shelter.longitude,
      ),
    });
  }

  await prisma.$disconnect();
}

main().catch(console.error);