
export type RoadNode = {
  id: string;
  latitude: number;
  longitude: number;
};

export type RoadEdge = {
  fromNodeId: string;
  toNodeId: string;
  travelMinutes: number;
  isClosed: boolean;
};

export type Shelter = {
  id: string;
  latitude: number;
  longitude: number;
  capacity: number;
  occupied: number;
  isAvailable: boolean;
  isVerified: boolean;
};

export type EvacuationRequest = {
  id: string;
  originNodeId: string;
  people: number;
  priority: number;
};

export type RouteResult = {
  nodeIds: string[];
  minutes: number;
};

export type Allocation = {
  requestId: string;
  shelterId: string;
  people: number;
  route: string[];
  minutes: number;
};

type HeapEntry = {
  id: string;
  priority: number;
};

function heapEntryBefore(a: HeapEntry, b: HeapEntry) {
  return (
    a.priority < b.priority ||
    (
      a.priority === b.priority &&
      a.id.localeCompare(b.id) < 0
    )
  );
}

class MinHeap {
  private values: HeapEntry[] = [];

  get size() {
    return this.values.length;
  }

  push(entry: HeapEntry) {
    this.values.push(entry);
    let i = this.values.length - 1;

    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);

      if (
        heapEntryBefore(
          this.values[parent],
          this.values[i],
        )
      ) {
        break;
      }

      [
        this.values[parent],
        this.values[i],
      ] = [
        this.values[i],
        this.values[parent],
      ];

      i = parent;
    }
  }

  pop(): HeapEntry | undefined {
    if (!this.values.length) return undefined;

    const minimum = this.values[0];
    const last = this.values.pop()!;

    if (!this.values.length) return minimum;

    this.values[0] = last;
    let i = 0;

    while (true) {
      const left = i * 2 + 1;
      const right = left + 1;
      let smallest = i;

      if (
        left < this.values.length &&
        heapEntryBefore(
          this.values[left],
          this.values[smallest],
        )
      ) {
        smallest = left;
      }

      if (
        right < this.values.length &&
        heapEntryBefore(
          this.values[right],
          this.values[smallest],
        )
      ) {
        smallest = right;
      }

      if (smallest === i) break;

      [
        this.values[i],
        this.values[smallest],
      ] = [
        this.values[smallest],
        this.values[i],
      ];

      i = smallest;
    }

    return minimum;
  }
}

const MAX_CONNECTOR_DISTANCE_METERS = 1500;
const WALKING_SPEED_METERS_PER_MINUTE = 5000 / 60;

function isValidCoordinate(point: {
  latitude: number;
  longitude: number;
}) {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}

function distance(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const rad = (value: number) =>
    (value * Math.PI) / 180;

  const radius = 6371000;

  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const lat1 = rad(a.latitude);
  const lat2 = rad(b.latitude);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(dLon / 2) ** 2;

  return (
    2 *
    radius *
    Math.asin(
      Math.sqrt(
        Math.min(1, Math.max(0, h)),
      ),
    )
  );
}

function connectorMinutes(meters: number) {
  return meters / WALKING_SPEED_METERS_PER_MINUTE;
}

function createRouter(
  nodes: RoadNode[],
  edges: RoadEdge[],
) {
  const validNodes = nodes.filter(isValidCoordinate);

  const nodeMap = new Map(
    validNodes.map((node) => [node.id, node]),
  );

  const adjacency = new Map<string, RoadEdge[]>();
  const incomingNodes = new Set<string>();
  const outgoingNodes = new Set<string>();

  for (const edge of edges) {
    if (
      edge.isClosed ||
      !Number.isFinite(edge.travelMinutes) ||
      edge.travelMinutes < 0 ||
      !nodeMap.has(edge.fromNodeId) ||
      !nodeMap.has(edge.toNodeId)
    ) {
      continue;
    }

    const list =
      adjacency.get(edge.fromNodeId) ?? [];

    list.push(edge);
    adjacency.set(edge.fromNodeId, list);

    outgoingNodes.add(edge.fromNodeId);
    incomingNodes.add(edge.toNodeId);
  }

  // Deterministic route selection across repeated replans.
  for (const list of adjacency.values()) {
    list.sort(
      (a, b) =>
        a.toNodeId.localeCompare(b.toNodeId) ||
        a.travelMinutes - b.travelMinutes,
    );
  }

  function nearestNode(
    point: RoadNode | Shelter,
    candidates: Set<string>,
  ) {
    let nearest: RoadNode | undefined;
    let nearestDistance = Infinity;

    const orderedIds = [...candidates].sort(
      (a, b) => a.localeCompare(b),
    );

    for (const id of orderedIds) {
      const candidate = nodeMap.get(id);
      if (!candidate) continue;

      const meters = distance(point, candidate);

      if (meters < nearestDistance) {
        nearest = candidate;
        nearestDistance = meters;
      }
    }

    if (
      !nearest ||
      nearestDistance > MAX_CONNECTOR_DISTANCE_METERS
    ) {
      return undefined;
    }

    return {
      node: nearest,
      meters: nearestDistance,
    };
  }

  function runDijkstra(source: string) {
    const distances = new Map<string, number>([
      [source, 0],
    ]);

    const previous = new Map<string, string>();
    const heap = new MinHeap();

    heap.push({
      id: source,
      priority: 0,
    });

    while (heap.size) {
      const current = heap.pop()!;
      const best = distances.get(current.id);

      if (
        best === undefined ||
        current.priority > best
      ) {
        continue;
      }

      for (
        const edge of adjacency.get(current.id) ?? []
      ) {
        const next =
          current.priority + edge.travelMinutes;

        if (
          next <
          (distances.get(edge.toNodeId) ?? Infinity)
        ) {
          distances.set(edge.toNodeId, next);
          previous.set(
            edge.toNodeId,
            current.id,
          );

          heap.push({
            id: edge.toNodeId,
            priority: next,
          });
        }
      }
    }

    return {
      distances,
      previous,
    };
  }

  function buildRoute(
    source: string,
    destination: string,
    previous: Map<string, string>,
  ) {
    const path = [destination];
    let current = destination;

    while (current !== source) {
      const parent = previous.get(current);

      if (!parent) return null;

      path.unshift(parent);
      current = parent;
    }

    return path;
  }

  function resolveOrigin(originId: string) {
    const origin = nodeMap.get(originId);

    if (!origin) return undefined;

    if (outgoingNodes.has(originId)) {
      return {
        node: origin,
        meters: 0,
      };
    }

    return nearestNode(origin, outgoingNodes);
  }

  function shortestPath(
    startId: string,
    endId: string,
  ): RouteResult | null {
    const start = resolveOrigin(startId);
    const end = nodeMap.get(endId);

    if (!start || !end) return null;

    if (start.node.id === endId) {
      return {
        nodeIds: [startId],
        minutes: 0,
      };
    }

    const { distances, previous } =
      runDijkstra(start.node.id);

    let destination = endId;
    let endMeters = 0;
    let routeMinutes = distances.get(endId);

    if (
      routeMinutes === undefined ||
      !incomingNodes.has(endId)
    ) {
      let best = Infinity;
      let bestId: string | undefined;

      const orderedIds = [...incomingNodes].sort(
        (a, b) => a.localeCompare(b),
      );

      for (const id of orderedIds) {
        const node = nodeMap.get(id);
        const networkMinutes = distances.get(id);

        if (
          !node ||
          networkMinutes === undefined
        ) {
          continue;
        }

        const meters = distance(end, node);

        if (
          meters > MAX_CONNECTOR_DISTANCE_METERS
        ) {
          continue;
        }

        const total =
          networkMinutes + connectorMinutes(meters);

        if (total < best) {
          best = total;
          bestId = id;
          endMeters = meters;
        }
      }

      if (!bestId) return null;

      destination = bestId;
      routeMinutes = distances.get(bestId);
    }

    const path = buildRoute(
      start.node.id,
      destination,
      previous,
    );

    if (
      !path ||
      routeMinutes === undefined
    ) {
      return null;
    }

    if (start.meters > 0) {
      path.unshift(startId);
    }

    return {
      nodeIds: path,
      minutes:
        routeMinutes +
        connectorMinutes(start.meters) +
        connectorMinutes(endMeters),
    };
  }

  function routeToShelter(
    originId: string,
    shelter: Shelter,
  ): RouteResult | null {
    const start = resolveOrigin(originId);

    if (!start) return null;

    const { distances, previous } =
      runDijkstra(start.node.id);

    let bestTotal = Infinity;
    let bestId: string | undefined;
    let bestNetworkMinutes = 0;
    let bestConnectorMeters = 0;

    // Evaluate every reachable network node. A shelter may be closest
    // to a valid road endpoint which has no incoming edge of its own.
    for (const [id, networkMinutes] of distances) {
      const node = nodeMap.get(id);

      if (!node) continue;

      const meters = distance(shelter, node);

      if (
        meters > MAX_CONNECTOR_DISTANCE_METERS
      ) {
        continue;
      }

      const total =
        networkMinutes + connectorMinutes(meters);

      if (
        total < bestTotal ||
        (
          total === bestTotal &&
          (
            bestId === undefined ||
            id.localeCompare(bestId) < 0
          )
        )
      ) {
        bestTotal = total;
        bestId = id;
        bestNetworkMinutes = networkMinutes;
        bestConnectorMeters = meters;
      }
    }

    if (!bestId) return null;

    const path = buildRoute(
      start.node.id,
      bestId,
      previous,
    );

    if (!path) return null;

    if (start.meters > 0) {
      path.unshift(originId);
    }

    return {
      nodeIds: path,
      minutes:
        bestNetworkMinutes +
        connectorMinutes(start.meters) +
        connectorMinutes(bestConnectorMeters),
    };
  }

  return {
    shortestPath,
    routeToShelter,
  };
}

export function shortestPath(
  nodes: RoadNode[],
  edges: RoadEdge[],
  startId: string,
  endId: string,
): RouteResult | null {
  return createRouter(nodes, edges).shortestPath(
    startId,
    endId,
  );
}

export function allocateEvacuations(
  nodes: RoadNode[],
  edges: RoadEdge[],
  shelters: Shelter[],
  requests: EvacuationRequest[],
): {
  allocations: Allocation[];
  unassigned: string[];
} {
  const router = createRouter(nodes, edges);

  const remainingCapacity = new Map(
    shelters.map((shelter) => {
      const validCapacity =
        Number.isInteger(shelter.capacity) &&
        shelter.capacity >= 0 &&
        Number.isInteger(shelter.occupied) &&
        shelter.occupied >= 0 &&
        shelter.occupied <= shelter.capacity;

      const canReceivePeople =
        shelter.isVerified &&
        shelter.isAvailable &&
        validCapacity &&
        isValidCoordinate(shelter);

      return [
        shelter.id,
        canReceivePeople
          ? shelter.capacity - shelter.occupied
          : 0,
      ] as const;
    }),
  );

  const allocations: Allocation[] = [];
  const unassigned: string[] = [];

  const sortedRequests = [...requests].sort(
    (a, b) =>
      b.priority - a.priority ||
      b.people - a.people ||
      a.id.localeCompare(b.id),
  );

  for (const request of sortedRequests) {
    if (
      !Number.isInteger(request.people) ||
      request.people <= 0 ||
      !Number.isInteger(request.priority) ||
      request.priority < 1 ||
      request.priority > 5
    ) {
      unassigned.push(request.id);
      continue;
    }

    const candidates = shelters
      .filter(
        (shelter) =>
          (remainingCapacity.get(shelter.id) ?? 0) > 0,
      )
      .map((shelter) => ({
        shelter,
        route: router.routeToShelter(
          request.originNodeId,
          shelter,
        ),
      }))
      .filter(
        (
          item,
        ): item is {
          shelter: Shelter;
          route: RouteResult;
        } => item.route !== null,
      )
      .sort(
        (a, b) =>
          a.route.minutes - b.route.minutes ||
          a.shelter.id.localeCompare(b.shelter.id),
      );

    const reachableCapacity = candidates.reduce(
      (sum, item) =>
        sum +
        (remainingCapacity.get(item.shelter.id) ?? 0),
      0,
    );

    // A request is never partially assigned. It can be distributed
    // across several shelters only when its entire group can be placed.
    if (reachableCapacity < request.people) {
      unassigned.push(request.id);
      continue;
    }

    let remainingPeople = request.people;

    for (const candidate of candidates) {
      if (!remainingPeople) break;

      const available =
        remainingCapacity.get(candidate.shelter.id) ?? 0;

      const people = Math.min(
        available,
        remainingPeople,
      );

      if (people <= 0) continue;

      allocations.push({
        requestId: request.id,
        shelterId: candidate.shelter.id,
        people,
        route: candidate.route.nodeIds,
        minutes: candidate.route.minutes,
      });

      remainingCapacity.set(
        candidate.shelter.id,
        available - people,
      );

      remainingPeople -= people;
    }
  }

  return {
    allocations,
    unassigned,
  };
}
