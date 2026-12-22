
import test from "node:test";
import assert from "node:assert/strict";

import {
  shortestPath,
  allocateEvacuations,
  type RoadNode,
  type RoadEdge,
  type Shelter,
  type EvacuationRequest,
} from "./engine";

const nodes: RoadNode[] = [
  { id: "A", latitude: 27.7, longitude: 85.3 },
  { id: "B", latitude: 27.7, longitude: 85.31 },
  { id: "C", latitude: 27.7, longitude: 85.32 },
];

const edges: RoadEdge[] = [
  {
    fromNodeId: "A",
    toNodeId: "B",
    travelMinutes: 5,
    isClosed: false,
  },
  {
    fromNodeId: "B",
    toNodeId: "C",
    travelMinutes: 5,
    isClosed: false,
  },
  {
    fromNodeId: "A",
    toNodeId: "C",
    travelMinutes: 20,
    isClosed: false,
  },
];

/* ------------------------------------------------------------------
   TEST FIXTURES

   Shelters default to verified. Individual tests can explicitly
   override this when testing unverified shelter behaviour.
------------------------------------------------------------------ */

function makeShelter(
  overrides: Pick<
    Shelter,
    "id" | "latitude" | "longitude" | "capacity"
  > &
    Partial<Shelter>,
): Shelter {
  return {
    occupied: 0,
    isAvailable: true,
    isVerified: true,
    ...overrides,
  };
}

function makeRequest(
  overrides: Pick<
    EvacuationRequest,
    "id" | "originNodeId" | "people"
  > &
    Partial<EvacuationRequest>,
): EvacuationRequest {
  return {
    priority: 3,
    ...overrides,
  };
}

/* ------------------------------------------------------------------
   SHORTEST PATH
------------------------------------------------------------------ */

test("finds the fastest route", () => {
  const result = shortestPath(
    nodes,
    edges,
    "A",
    "C",
  );

  assert.deepEqual(
    result?.nodeIds,
    ["A", "B", "C"],
  );

  assert.equal(result?.minutes, 10);
});

test("avoids closed roads", () => {
  const result = shortestPath(
    nodes,
    [
      { ...edges[0], isClosed: true },
      edges[1],
      edges[2],
    ],
    "A",
    "C",
  );

  assert.deepEqual(
    result?.nodeIds,
    ["A", "C"],
  );

  assert.equal(result?.minutes, 20);
});

test("returns null when no route exists", () => {
  const result = shortestPath(
    nodes,
    [],
    "A",
    "C",
  );

  assert.equal(result, null);
});

test("returns null for unknown origin nodes", () => {
  const result = shortestPath(
    nodes,
    edges,
    "UNKNOWN",
    "C",
  );

  assert.equal(result, null);
});

test("chooses a stable route when multiple paths have equal cost", () => {
  const routingNodes: RoadNode[] = [
    { id: "origin", latitude: 27.7, longitude: 85.3 },
    { id: "B", latitude: 27.7, longitude: 85.31 },
    { id: "C", latitude: 27.71, longitude: 85.3 },
    { id: "destination", latitude: 27.71, longitude: 85.31 },
  ];

  const equalCostEdges: RoadEdge[] = [
    {
      fromNodeId: "origin",
      toNodeId: "C",
      travelMinutes: 2,
      isClosed: false,
    },
    {
      fromNodeId: "C",
      toNodeId: "destination",
      travelMinutes: 2,
      isClosed: false,
    },
    {
      fromNodeId: "origin",
      toNodeId: "B",
      travelMinutes: 2,
      isClosed: false,
    },
    {
      fromNodeId: "B",
      toNodeId: "destination",
      travelMinutes: 2,
      isClosed: false,
    },
  ];

  const result = shortestPath(
    routingNodes,
    equalCostEdges,
    "origin",
    "destination",
  );

  assert.deepEqual(
    result?.nodeIds,
    ["origin", "B", "destination"],
  );

  assert.equal(result?.minutes, 4);
});

/* ------------------------------------------------------------------
   PRIORITY AND CAPACITY ALLOCATION
------------------------------------------------------------------ */

test("allocates higher priority requests first", () => {
  const result = allocateEvacuations(
    nodes,
    edges,
    [
      makeShelter({
        id: "S1",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 100,
      }),
    ],
    [
      makeRequest({
        id: "low",
        originNodeId: "A",
        people: 80,
        priority: 1,
      }),
      makeRequest({
        id: "high",
        originNodeId: "A",
        people: 80,
        priority: 5,
      }),
    ],
  );

  assert.equal(
    result.allocations.length,
    1,
  );

  assert.equal(
    result.allocations[0].requestId,
    "high",
  );

  assert.deepEqual(
    result.unassigned,
    ["low"],
  );
});

test("splits a request across available shelters", () => {
  const result = allocateEvacuations(
    nodes,
    edges,
    [
      makeShelter({
        id: "S1",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 50,
      }),
      makeShelter({
        id: "S2",
        latitude: 27.7,
        longitude: 85.31,
        capacity: 50,
      }),
    ],
    [
      makeRequest({
        id: "request",
        originNodeId: "A",
        people: 80,
        priority: 5,
      }),
    ],
  );

  assert.equal(
    result.allocations.length,
    2,
  );

  assert.equal(
    result.allocations.reduce(
      (sum, item) => sum + item.people,
      0,
    ),
    80,
  );

  assert.deepEqual(
    result.unassigned,
    [],
  );
});

test("never exceeds shelter capacity", () => {
  const shelters = [
    makeShelter({
      id: "S1",
      latitude: 27.7,
      longitude: 85.32,
      capacity: 100,
      occupied: 35,
    }),
  ];

  const result = allocateEvacuations(
    nodes,
    edges,
    shelters,
    [
      makeRequest({
        id: "request",
        originNodeId: "A",
        people: 80,
        priority: 5,
      }),
    ],
  );

  const allocated = result.allocations.reduce(
    (sum, item) => sum + item.people,
    0,
  );

  assert.ok(
    allocated <=
      shelters[0].capacity - shelters[0].occupied,
  );

  assert.deepEqual(
    result.unassigned,
    ["request"],
  );
});

test("does not partially allocate a request when capacity is insufficient", () => {
  const result = allocateEvacuations(
    nodes,
    edges,
    [
      makeShelter({
        id: "S1",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 100,
        occupied: 15,
      }),
    ],
    [
      makeRequest({
        id: "priority-a",
        originNodeId: "A",
        people: 60,
        priority: 5,
      }),
      makeRequest({
        id: "priority-b",
        originNodeId: "A",
        people: 60,
        priority: 4,
      }),
    ],
  );

  const allocatedByRequest = new Map<
    string,
    number
  >();

  for (const allocation of result.allocations) {
    allocatedByRequest.set(
      allocation.requestId,
      (
        allocatedByRequest.get(allocation.requestId) ??
        0
      ) + allocation.people,
    );
  }

  for (const request of [
    { id: "priority-a", people: 60 },
    { id: "priority-b", people: 60 },
  ]) {
    const allocated =
      allocatedByRequest.get(request.id) ?? 0;

    assert.ok(
      allocated === 0 ||
        allocated === request.people,
    );
  }

  const totalAllocated =
    result.allocations.reduce(
      (sum, item) => sum + item.people,
      0,
    );

  assert.ok(totalAllocated <= 85);

  assert.deepEqual(
    result.unassigned,
    ["priority-b"],
  );
});

test("uses stable shelter ordering when travel times are equal", () => {
  const result = allocateEvacuations(
    nodes,
    edges,
    [
      makeShelter({
        id: "shelter-z",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 100,
      }),
      makeShelter({
        id: "shelter-a",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 100,
      }),
    ],
    [
      makeRequest({
        id: "request",
        originNodeId: "A",
        people: 10,
        priority: 3,
      }),
    ],
  );

  assert.equal(
    result.allocations[0]?.shelterId,
    "shelter-a",
  );
});

/* ------------------------------------------------------------------
   SHELTER ELIGIBILITY
------------------------------------------------------------------ */

test("never assigns people to unverified shelters", () => {
  const result = allocateEvacuations(
    nodes,
    edges,
    [
      makeShelter({
        id: "unverified",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 100,
        isVerified: false,
      }),
    ],
    [
      makeRequest({
        id: "request",
        originNodeId: "A",
        people: 40,
        priority: 5,
      }),
    ],
  );

  assert.deepEqual(
    result.allocations,
    [],
  );

  assert.deepEqual(
    result.unassigned,
    ["request"],
  );
});

test("does not assign people to unavailable shelters", () => {
  const result = allocateEvacuations(
    nodes,
    edges,
    [
      makeShelter({
        id: "unavailable",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 100,
        isAvailable: false,
      }),
    ],
    [
      makeRequest({
        id: "request",
        originNodeId: "A",
        people: 40,
      }),
    ],
  );

  assert.deepEqual(result.allocations, []);
  assert.deepEqual(result.unassigned, ["request"]);
});

test("does not allocate against malformed or over-capacity shelters", () => {
  const invalidShelters: Shelter[] = [
    makeShelter({
      id: "over-capacity",
      latitude: 27.7,
      longitude: 85.32,
      capacity: 10,
      occupied: 11,
    }),
    makeShelter({
      id: "invalid-capacity",
      latitude: 27.7,
      longitude: 85.31,
      capacity: Number.NaN,
    }),
  ];

  const result = allocateEvacuations(
    nodes,
    edges,
    invalidShelters,
    [
      makeRequest({
        id: "request",
        originNodeId: "A",
        people: 5,
      }),
    ],
  );

  assert.deepEqual(result.allocations, []);
  assert.deepEqual(result.unassigned, ["request"]);
});

/* ------------------------------------------------------------------
   ROAD CONNECTIVITY AND SHELTER ACCESS
------------------------------------------------------------------ */

test("snaps a disconnected origin to a nearby connected road node", () => {
  const disconnectedNodes: RoadNode[] = [
    ...nodes,
    {
      id: "isolated-origin",
      latitude: 27.7001,
      longitude: 85.3,
    },
  ];

  const result = allocateEvacuations(
    disconnectedNodes,
    edges,
    [
      makeShelter({
        id: "S1",
        latitude: 27.7,
        longitude: 85.32,
        capacity: 300,
      }),
    ],
    [
      makeRequest({
        id: "request",
        originNodeId: "isolated-origin",
        people: 250,
        priority: 3,
      }),
    ],
  );

  assert.equal(result.allocations.length, 1);
  assert.equal(result.allocations[0].people, 250);

  assert.equal(
    result.allocations[0].route[0],
    "isolated-origin",
  );

  assert.deepEqual(result.unassigned, []);
});

test("uses a reachable shelter access node instead of a disconnected nearest node", () => {
  const routingNodes: RoadNode[] = [
    { id: "origin", latitude: 27.7, longitude: 85.3 },
    { id: "reachable-access", latitude: 27.7, longitude: 85.31 },
    { id: "isolated-a", latitude: 27.7, longitude: 85.3201 },
    { id: "isolated-nearest", latitude: 27.7, longitude: 85.3202 },
  ];

  const routingEdges: RoadEdge[] = [
    {
      fromNodeId: "origin",
      toNodeId: "reachable-access",
      travelMinutes: 4,
      isClosed: false,
    },
    {
      fromNodeId: "isolated-a",
      toNodeId: "isolated-nearest",
      travelMinutes: 1,
      isClosed: false,
    },
  ];

  const result = allocateEvacuations(
    routingNodes,
    routingEdges,
    [
      makeShelter({
        id: "shelter",
        latitude: 27.7,
        longitude: 85.3202,
        capacity: 250,
      }),
    ],
    [
      makeRequest({
        id: "request",
        originNodeId: "origin",
        people: 250,
        priority: 5,
      }),
    ],
  );

  assert.equal(result.allocations.length, 1);

  assert.deepEqual(
    result.allocations[0].route,
    ["origin", "reachable-access"],
  );

  assert.deepEqual(result.unassigned, []);
});

test("does not snap an origin beyond the connector distance limit", () => {
  const farOrigin: RoadNode[] = [
    { id: "origin", latitude: 27.7, longitude: 85.3 },
    { id: "road", latitude: 27.73, longitude: 85.3 },
    { id: "shelter-road", latitude: 27.73, longitude: 85.31 },
  ];

  const result = allocateEvacuations(
    farOrigin,
    [
      {
        fromNodeId: "road",
        toNodeId: "shelter-road",
        travelMinutes: 5,
        isClosed: false,
      },
    ],
    [
      makeShelter({
        id: "s",
        latitude: 27.73,
        longitude: 85.31,
        capacity: 10,
      }),
    ],
    [
      makeRequest({
        id: "r",
        originNodeId: "origin",
        people: 5,
        priority: 1,
      }),
    ],
  );

  assert.deepEqual(result.allocations, []);
  assert.deepEqual(result.unassigned, ["r"]);
});

test("routes to a shelter beside a reachable source node without an incoming edge", () => {
  const result = allocateEvacuations(
    nodes,
    edges,
    [
      makeShelter({
        id: "near-origin",
        latitude: nodes[0].latitude,
        longitude: nodes[0].longitude,
        capacity: 20,
      }),
    ],
    [
      makeRequest({
        id: "nearby-request",
        originNodeId: "A",
        people: 10,
        priority: 3,
      }),
    ],
  );

  assert.deepEqual(
    result.allocations[0]?.route,
    ["A"],
  );

  assert.equal(
    result.allocations[0]?.minutes,
    0,
  );

  assert.deepEqual(result.unassigned, []);
});
