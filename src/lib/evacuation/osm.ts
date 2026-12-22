import "server-only";

type OSMNode = {
  type: "node";
  id: number;
  lat: number;
  lon: number;
  tags?: {
    name?: string;
  };
};

type OSMWay = {
  type: "way";
  id: number;
  nodes: number[];
  tags?: {
    highway?: string;
    name?: string;
    oneway?: string;
    junction?: string;
  };
};

type OSMElement = OSMNode | OSMWay;

type OSMResponse = {
  elements: OSMElement[];
};

type OSMGeometry = {
  lat: number;
  lon: number;
};

const HIGHWAY_SPEEDS: Record<string, number> = {
  motorway: 65,
  motorway_link: 35,
  trunk: 55,
  trunk_link: 30,
  primary: 40,
  primary_link: 25,
  secondary: 35,
  secondary_link: 25,
  tertiary: 30,
  tertiary_link: 20,
  unclassified: 25,
  residential: 20,
  living_street: 10,
  service: 10,
  road: 20,
};

const SUPPORTED_HIGHWAYS = new Set(
  Object.keys(HIGHWAY_SPEEDS),
);

function haversine(a: OSMGeometry, b: OSMGeometry) {
  const radians = (value: number) => (value * Math.PI) / 180;
  const radius = 6371000;

  const dLat = radians(b.lat - a.lat);
  const dLon = radians(b.lon - a.lon);

  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) *
      Math.cos(lat2) *
      Math.sin(dLon / 2) ** 2;

  return 2 * radius * Math.asin(Math.sqrt(h));
}

async function fetchOSMData(
  south: number,
  west: number,
  north: number,
  east: number,
): Promise<OSMResponse> {
  const apiKey = process.env.OVERPASS_NEXTGIS_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "OVERPASS_NEXTGIS_API_KEY is not configured. Road-network discovery requires the configured Overpass service.",
    );
  }

  const highwayPattern = [...SUPPORTED_HIGHWAYS].join("|");
  const query = `
    [out:json][timeout:60];
    (
      way["highway"~"^(${highwayPattern})$"](${south},${west},${north},${east});
    );
    out body;
    >;
    out skel qt;
  `;

  const endpoint = `https://overpass.nextgis.com/${encodeURIComponent(apiKey)}/api/interpreter`;
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
      Accept: "application/json",
      "User-Agent": process.env.KERNEL0_USER_AGENT?.trim() ||
        "Kernel0/1.0 (emergency road-network discovery)",
    },
    body: new URLSearchParams({ data: query }).toString(),
    signal: AbortSignal.timeout(90000),
    cache: "no-store",
  });

  const responseBody = await response.text();
  if (!response.ok) {
    throw new Error(
      `NextGIS Overpass road discovery failed (HTTP ${response.status}): ${responseBody.slice(0, 350)}`,
    );
  }

  if (responseBody.trimStart().startsWith("<")) {
    throw new Error("NextGIS Overpass returned an HTML response instead of road data.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(responseBody);
  } catch {
    throw new Error("NextGIS Overpass returned invalid JSON for road discovery.");
  }

  if (!payload || typeof payload !== "object") {
    throw new Error("NextGIS Overpass returned an unreadable road response.");
  }

  const record = payload as { elements?: unknown; remark?: unknown };
  if (typeof record.remark === "string" && record.remark.trim()) {
    throw new Error(`NextGIS Overpass query failed: ${record.remark.slice(0, 300)}`);
  }

  if (!Array.isArray(record.elements)) {
    throw new Error("NextGIS Overpass response did not contain an elements array.");
  }

  const elements = record.elements.filter((element): element is OSMElement => {
    if (!element || typeof element !== "object") return false;
    const candidate = element as Record<string, unknown>;
    if (candidate.type === "node") {
      return Number.isInteger(candidate.id) &&
        typeof candidate.lat === "number" &&
        typeof candidate.lon === "number";
    }
    if (candidate.type === "way") {
      return Number.isInteger(candidate.id) &&
        Array.isArray(candidate.nodes) &&
        !!candidate.tags && typeof candidate.tags === "object";
    }
    return false;
  });

  return { elements };
}

export async function fetchOSMRoads(
  south: number,
  west: number,
  north: number,
  east: number,
) {
  const data = await fetchOSMData(
    south,
    west,
    north,
    east,
  );

  const osmNodes = new Map<number, OSMNode>();
  const ways: OSMWay[] = [];

  // Separate node elements from way elements.
  for (const element of data.elements) {
    if (element.type === "node") {
      osmNodes.set(element.id, element);
    }

    if (element.type === "way") {
      ways.push(element);
    }
  }

  const nodes = new Map<
    string,
    {
      id: string;
      name: string;
      latitude: number;
      longitude: number;
    }
  >();

  const edges: {
    id: string;
    fromNodeId: string;
    toNodeId: string;
    distanceMeters: number;
    travelMinutes: number;
    isClosed: boolean;
  }[] = [];

  const edgeIds = new Set<string>();

  let importedWays = 0;

  for (const way of ways) {
    const highway = way.tags?.highway;

    if (
      !highway ||
      !SUPPORTED_HIGHWAYS.has(highway) ||
      !Array.isArray(way.nodes) ||
      way.nodes.length < 2
    ) {
      continue;
    }

    const speed = HIGHWAY_SPEEDS[highway] ?? 20;

    const wayNodes: OSMNode[] = [];

    for (const osmNodeId of way.nodes) {
      const osmNode = osmNodes.get(osmNodeId);

      if (!osmNode) {
        continue;
      }

      wayNodes.push(osmNode);

      const id = `osm-node-${osmNode.id}`;

      nodes.set(id, {
        id,
        name:
          osmNode.tags?.name ||
          way.tags?.name ||
          `Road node ${osmNode.id}`,
        latitude: osmNode.lat,
        longitude: osmNode.lon,
      });
    }

    if (wayNodes.length < 2) {
      continue;
    }

    importedWays++;

    const oneway = way.tags?.oneway;

    const reverseOnly = oneway === "-1";

    const explicitlyTwoWay =
      oneway === "no" ||
      oneway === "0" ||
      oneway === "false";

    const isOneWay =
      !explicitlyTwoWay &&
      (
        oneway === "yes" ||
        oneway === "1" ||
        reverseOnly ||
        way.tags?.junction === "roundabout"
      );

    for (let i = 0; i < wayNodes.length - 1; i++) {
      const first = wayNodes[i];
      const second = wayNodes[i + 1];

      const distanceMeters = haversine(
        first,
        second,
      );

      if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
        continue;
      }

      const travelMinutes =
        (distanceMeters / 1000 / speed) * 60;

      const makeEdge = (
        from: number,
        to: number,
      ) => {
        const id = `osm-edge-${way.id}-${from}-${to}`;

        if (edgeIds.has(id)) {
          return;
        }

        edgeIds.add(id);

        edges.push({
          id,
          fromNodeId: `osm-node-${from}`,
          toNodeId: `osm-node-${to}`,
          distanceMeters,
          travelMinutes,
          isClosed: false,
        });
      };

      if (reverseOnly) {
        makeEdge(second.id, first.id);
      } else {
        makeEdge(first.id, second.id);
      }

      if (!isOneWay) {
        if (reverseOnly) {
          makeEdge(first.id, second.id);
        } else {
          makeEdge(second.id, first.id);
        }
      }
    }
  }

  return {
    nodes: [...nodes.values()],
    edges,
    wayCount: importedWays,
  };
}
