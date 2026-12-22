export const DEMO_INCIDENT_ID = "kernel0-evacuation-lifecycle-test";
export const DEMO_INCIDENT_TITLE = "TEST DATA | Evacuation Lifecycle Demonstration";

export const DEMO_NODES: Array<{
  id: string;
  name: string;
  latitude: number;
  longitude: number;
}> = [
  { id: "k0test-node-west", name: "West Assembly Point", latitude: 27.7048, longitude: 85.3078 },
  { id: "k0test-node-central", name: "Central Junction", latitude: 27.7002, longitude: 85.3198 },
  { id: "k0test-node-east", name: "East Assembly Point", latitude: 27.697, longitude: 85.333 },
  { id: "k0test-node-north", name: "North Junction", latitude: 27.7108, longitude: 85.3215 },
  { id: "k0test-node-south", name: "South Assembly Point", latitude: 27.6895, longitude: 85.3208 },
];

export const DEMO_EDGES = [
  ["west", "central", 1450, 5],
  ["central", "west", 1450, 5],
  ["central", "east", 1500, 6],
  ["east", "central", 1500, 6],
  ["central", "north", 1200, 5],
  ["north", "central", 1200, 5],
  ["central", "south", 1300, 6],
  ["south", "central", 1300, 6],
] as const;

export const demoEdgeId = (index: number) => `k0test-edge-${String(index + 1).padStart(3, "0")}`;

export const DEMO_SHELTERS = [
  {
    id: "k0test-shelter-north", incidentId: DEMO_INCIDENT_ID,
    name: "North Emergency Relief Centre", latitude: 27.7106, longitude: 85.3219,
    capacity: 60, occupied: 0, isAvailable: true, source: "MANUAL", isVerified: true,
  },
  {
    id: "k0test-shelter-south", incidentId: DEMO_INCIDENT_ID,
    name: "South Community Shelter", latitude: 27.6892, longitude: 85.321,
    capacity: 60, occupied: 0, isAvailable: true, source: "MANUAL", isVerified: true,
  },
  {
    id: "k0test-shelter-east", incidentId: DEMO_INCIDENT_ID,
    name: "East Relief Centre", latitude: 27.6972, longitude: 85.3334,
    capacity: 60, occupied: 0, isAvailable: true, source: "MANUAL", isVerified: true,
  },
];

export const DEMO_REQUESTS = [
  { id: "k0test-request-001", incidentId: DEMO_INCIDENT_ID, originNodeId: "k0test-node-west", people: 30, priority: 5, status: "PENDING" as const },
  { id: "k0test-request-002", incidentId: DEMO_INCIDENT_ID, originNodeId: "k0test-node-east", people: 35, priority: 4, status: "PENDING" as const },
  { id: "k0test-request-003", incidentId: DEMO_INCIDENT_ID, originNodeId: "k0test-node-north", people: 25, priority: 3, status: "PENDING" as const },
];
