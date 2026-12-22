import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchOSMRoads } from "@/lib/evacuation/osm";
import {
  facilityType,
  isPotentialFacility,
  isPublicShelterCandidate,
} from "@/lib/geography/osm-facility-types";

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const PUBLIC_FACILITY_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const PROVIDER_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

const BATCH_SIZE = 500;
const FACILITY_WRITE_BATCH_SIZE = 20;

const PUBLIC_PROVIDER_UNAVAILABLE_MESSAGE =
  "Live facility discovery is temporarily unavailable. Previously saved map data is being shown when available. Please try again shortly.";

type IncidentLocation = {
  id: string;
  centerLatitude: number | null;
  centerLongitude: number | null;
  boundsSouth: number | null;
  boundsWest: number | null;
  boundsNorth: number | null;
  boundsEast: number | null;
};

type RoadNetwork = Awaited<ReturnType<typeof fetchOSMRoads>>;

type OSMElement = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: {
    lat: number;
    lon: number;
  };
  tags?: Record<string, string>;
};

type FacilityCacheState = {
  sourceRefs: string[] | null;
  providerUnavailable: boolean;
};

function expiryDate() {
  return new Date(Date.now() + CACHE_TTL_MS);
}

function isFresh(expiresAt: Date | null | undefined) {
  return Boolean(
    expiresAt && expiresAt.getTime() > Date.now(),
  );
}

function getIncidentBounds(incident: IncidentLocation) {
  if (
    incident.boundsSouth !== null &&
    incident.boundsWest !== null &&
    incident.boundsNorth !== null &&
    incident.boundsEast !== null
  ) {
    return {
      south: incident.boundsSouth,
      west: incident.boundsWest,
      north: incident.boundsNorth,
      east: incident.boundsEast,
    };
  }

  if (
    incident.centerLatitude === null ||
    incident.centerLongitude === null
  ) {
    throw new Error("Incident has no geographic centre.");
  }

  const latitudeDelta = 5 / 111;

  const longitudeDelta = Math.min(
    180,
    latitudeDelta /
      Math.max(
        0.0001,
        Math.cos(
          (incident.centerLatitude * Math.PI) / 180,
        ),
      ),
  );

  return {
    south: Math.max(
      -90,
      incident.centerLatitude - latitudeDelta,
    ),
    west: Math.max(
      -180,
      incident.centerLongitude - longitudeDelta,
    ),
    north: Math.min(
      90,
      incident.centerLatitude + latitudeDelta,
    ),
    east: Math.min(
      180,
      incident.centerLongitude + longitudeDelta,
    ),
  };
}

function boundsCacheKey(
  bounds: ReturnType<typeof getIncidentBounds>,
) {
  return [
    "roads",
    bounds.south.toFixed(4),
    bounds.west.toFixed(4),
    bounds.north.toFixed(4),
    bounds.east.toFixed(4),
  ].join(":");
}

function facilityCacheKey(
  latitude: number,
  longitude: number,
) {
  return `facilities:${latitude.toFixed(4)}:${longitude.toFixed(4)}:5000:v3-healthcare-facilities`;
}

function publicFacilityCacheKey(
  latitude: number,
  longitude: number,
) {
  return [
    "public-facilities",
    latitude.toFixed(4),
    longitude.toFixed(4),
    "6000",
    "v4-public-potential-sites",
  ].join(":");
}

function getPoint(element: OSMElement) {
  return (
    element.center ??
    (element.lat !== undefined && element.lon !== undefined
      ? {
          lat: element.lat,
          lon: element.lon,
        }
      : null)
  );
}

/**
 * Supports both the original string-array cache format and the
 * newer object format used to retain provider outage state.
 */
function readFacilityCache(payload: unknown): FacilityCacheState {
  if (Array.isArray(payload)) {
    return {
      sourceRefs: payload.filter(
        (value): value is string =>
          typeof value === "string",
      ),
      providerUnavailable: false,
    };
  }

  if (
    !payload ||
    typeof payload !== "object"
  ) {
    return {
      sourceRefs: null,
      providerUnavailable: false,
    };
  }

  const value = payload as Record<string, unknown>;

  const sourceRefs = Array.isArray(value.sourceRefs)
    ? value.sourceRefs.filter(
        (entry): entry is string =>
          typeof entry === "string",
      )
    : null;

  return {
    sourceRefs,
    providerUnavailable:
      value.providerUnavailable === true,
  };
}

function facilityCachePayload(
  sourceRefs: string[],
  providerUnavailable: boolean,
): Prisma.InputJsonValue {
  return JSON.parse(
    JSON.stringify({
      version: 1,
      sourceRefs,
      providerUnavailable,
    }),
  ) as Prisma.InputJsonValue;
}

/**
 * Negative-cache a provider outage for five minutes.
 *
 * On update, fetchedAt is deliberately not changed. It must continue
 * to represent the last successful fetch, not the failed attempt.
 */
async function cacheFacilityProviderFailure(
  cacheKey: string,
  existingCache: {
    fetchedAt: Date;
  } | null,
  sourceRefs: string[],
) {
  const retryAt = new Date(
    Date.now() + PROVIDER_RETRY_COOLDOWN_MS,
  );

  const payload = facilityCachePayload(
    sourceRefs,
    true,
  );

  await prisma.geographicCache.upsert({
    where: { cacheKey },

    create: {
      cacheKey,
      kind: "FACILITIES",
      payload,
      fetchedAt: existingCache?.fetchedAt ?? new Date(0),
      expiresAt: retryAt,
    },

    update: {
      payload,
      expiresAt: retryAt,
    },
  });
}

async function fetchOSMFacilities(
  latitude: number,
  longitude: number,
  radiusMeters = 5000,
  includeGeneralFacilities = true,
): Promise<OSMElement[]> {
  const generalFacilityQueries = includeGeneralFacilities
    ? `
      nwr(around:${radiusMeters},${latitude},${longitude})["amenity"~"^(school|community_centre|place_of_worship|townhall|public_building)$"];
      nwr(around:${radiusMeters},${latitude},${longitude})["leisure"~"^(sports_centre|sports_hall)$"];
      nwr(around:${radiusMeters},${latitude},${longitude})["building"="public"];
    `
    : "";

  const query = `
    [out:json][timeout:18];
    (
      nwr(around:${radiusMeters},${latitude},${longitude})["emergency"~"^(shelter|assembly_point)$"];
      nwr(around:${radiusMeters},${latitude},${longitude})["amenity"="shelter"];
      nwr(around:${radiusMeters},${latitude},${longitude})["social_facility"="shelter"];

      nwr(around:${radiusMeters},${latitude},${longitude})["amenity"~"^(hospital|clinic|doctors|health_post|health_centre|health_center|dentist)$"];
      nwr(around:${radiusMeters},${latitude},${longitude})["healthcare"~"^(hospital|clinic|doctor|health_post|centre|center|health_centre|health_center|healthcare_centre|healthcare_center|dentist)$"];

      ${generalFacilityQueries}
    );
    out center tags;
  `;

  type Provider = {
    name: string;
    url: string;
  };

  const providers: Provider[] = [];

  // 1. NextGIS: global Overpass instance with an API key.
  const nextgisKey =
    process.env.OVERPASS_NEXTGIS_API_KEY?.trim();

  if (nextgisKey) {
    providers.push({
      name: "NextGIS",
      url: `https://overpass.nextgis.com/${encodeURIComponent(nextgisKey)}/api/interpreter`,
    });
  }

  // 2. Overpass.ch: optional authenticated provider.
  const overpassChKey =
    process.env.OVERPASS_CH_API_KEY?.trim();

  if (overpassChKey) {
    providers.push({
      name: "Overpass.ch",
      url: `https://api.overpass.ch/v1/${encodeURIComponent(overpassChKey)}/interpreter`,
    });
  }

  // 3. VK Maps: globally covered public Overpass instance.
  providers.push({
    name: "VK Maps",
    url: "https://maps.vk.com/osm/tools/overpass/api/interpreter",
  });

  // 4. Private.coffee: global public Overpass instance.
  providers.push({
    name: "Private.coffee",
    url: "https://overpass.private.coffee/api/interpreter",
  });

  // Optional additional endpoints supplied by the deployment.
  // Do not configure Kumi alongside Private.coffee: it is the
  // former endpoint name of the same service.
  const customEndpoints =
    process.env.OVERPASS_ENDPOINTS
      ?.split(",")
      .map((value) => value.trim())
      .filter(Boolean) ?? [];

  for (const endpoint of customEndpoints) {
    providers.push({
      name: "Custom Overpass",
      url: endpoint,
    });
  }

  // Deduplicate endpoints.
  const uniqueProviders = Array.from(
    new Map(
      providers.map((provider) => [
        provider.url,
        provider,
      ]),
    ).values(),
  );

  const errors: string[] = [];

  for (const provider of uniqueProviders) {
    try {
      const response = await fetch(provider.url, {
        method: "POST",

        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",

          Accept: "application/json",

          "User-Agent":
            process.env.KERNEL0_USER_AGENT ??
            "Kernel0/1.0 (Global emergency response coordination)",
        },

        body: new URLSearchParams({
          data: query,
        }).toString(),

        signal: AbortSignal.timeout(15000),
        cache: "no-store",
      });

      const body = await response.text();

      if (!response.ok) {
        errors.push(
          `${provider.name}: HTTP ${response.status}`,
        );

        continue;
      }

      // Some gateways return HTML error pages even with HTTP 200.
      if (body.trimStart().startsWith("<")) {
        errors.push(
          `${provider.name}: Returned an HTML error page.`,
        );

        continue;
      }

      let parsed: unknown;

      try {
        parsed = JSON.parse(body);
      } catch {
        errors.push(
          `${provider.name}: Invalid JSON response.`,
        );

        continue;
      }

      if (
        !parsed ||
        typeof parsed !== "object"
      ) {
        errors.push(
          `${provider.name}: Invalid response structure.`,
        );

        continue;
      }

      const data = parsed as {
        elements?: unknown;
        remark?: unknown;
      };

      if (typeof data.remark === "string") {
        errors.push(
          `${provider.name}: ${data.remark.slice(0, 180)}`,
        );

        continue;
      }

      if (!Array.isArray(data.elements)) {
        errors.push(
          `${provider.name}: Missing elements array.`,
        );

        continue;
      }

      const elements = data.elements.filter(
        (element): element is OSMElement => {
          if (
            !element ||
            typeof element !== "object"
          ) {
            return false;
          }

          const item = element as Partial<OSMElement>;

          return (
            (
              item.type === "node" ||
              item.type === "way" ||
              item.type === "relation"
            ) &&
            typeof item.id === "number"
          );
        },
      );

      console.info(
        `[FACILITY_DISCOVERY] Provider ${provider.name} succeeded with ${elements.length} records.`,
      );

      return elements;
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      console.warn(
        `[FACILITY_DISCOVERY] Provider ${provider.name} failed: ${message}`,
      );

      errors.push(
        `${provider.name}: ${message.slice(0, 180)}`,
      );
    }
  }

  throw new Error(
    `All facility discovery providers failed: ${errors.join(" | ")}`,
  );
}

async function saveRoadNetwork(
  incident: IncidentLocation,
) {
  await prisma.incident.update({
    where: { id: incident.id },
    data: {
      roadNetworkStatus: "RUNNING",
      roadNetworkError: null,
    },
  });

  try {
    const bounds = getIncidentBounds(incident);
    const cacheKey = boundsCacheKey(bounds);

    const cached = await prisma.geographicCache.findUnique({
      where: { cacheKey },
    });

    let network: RoadNetwork | null = null;
    let cacheUsed = false;

    if (cached && isFresh(cached.expiresAt)) {
      const payload =
        cached.payload as unknown as RoadNetwork;

      if (
        Array.isArray(payload?.nodes) &&
        Array.isArray(payload?.edges)
      ) {
        network = payload;
        cacheUsed = true;
      }
    }

    if (!network) {
      network = await fetchOSMRoads(
        bounds.south,
        bounds.west,
        bounds.north,
        bounds.east,
      );

      const payload = JSON.parse(
        JSON.stringify(network),
      ) as Prisma.InputJsonValue;

      await prisma.geographicCache.upsert({
        where: { cacheKey },

        create: {
          cacheKey,
          kind: "ROAD_NETWORK",
          boundsSouth: bounds.south,
          boundsWest: bounds.west,
          boundsNorth: bounds.north,
          boundsEast: bounds.east,
          payload,
          expiresAt: expiryDate(),
        },

        update: {
          kind: "ROAD_NETWORK",
          boundsSouth: bounds.south,
          boundsWest: bounds.west,
          boundsNorth: bounds.north,
          boundsEast: bounds.east,
          payload,
          fetchedAt: new Date(),
          expiresAt: expiryDate(),
        },
      });
    }

    if (!network.nodes.length || !network.edges.length) {
      throw new Error("No usable road network was returned.");
    }

    const nodeId = (id: string) =>
      `osm-${incident.id}-${id}`;

    for (
      let index = 0;
      index < network.nodes.length;
      index += BATCH_SIZE
    ) {
      const batch = network.nodes.slice(
        index,
        index + BATCH_SIZE,
      );

      await prisma.roadNode.createMany({
        data: batch.map((node) => ({
          ...node,
          id: nodeId(node.id),
          incidentId: incident.id,
        })),
        skipDuplicates: true,
      });
    }

    for (
      let index = 0;
      index < network.edges.length;
      index += BATCH_SIZE
    ) {
      const batch = network.edges.slice(
        index,
        index + BATCH_SIZE,
      );

      await prisma.roadEdge.createMany({
        data: batch.map((edge) => ({
          ...edge,
          id: `osm-${incident.id}-${edge.id}`,
          fromNodeId: nodeId(edge.fromNodeId),
          toNodeId: nodeId(edge.toNodeId),
          incidentId: incident.id,
        })),
        skipDuplicates: true,
      });
    }

    const [nodeCount, edgeCount] = await Promise.all([
      prisma.roadNode.count({
        where: { incidentId: incident.id },
      }),
      prisma.roadEdge.count({
        where: { incidentId: incident.id },
      }),
    ]);

    await prisma.incident.update({
      where: { id: incident.id },
      data: {
        roadNetworkStatus: "READY",
        roadNetworkError: null,
        geographyUpdatedAt: new Date(),
      },
    });

    await prisma.auditEvent.create({
      data: {
        incidentId: incident.id,
        action: "OSM_NETWORK_IMPORTED",
        summary:
          `Operational road network ready: ${nodeCount} nodes and ${edgeCount} segments.`,
        metadata: {
          nodes: nodeCount,
          edges: edgeCount,
          ways: network.wayCount,
          cacheUsed,
        },
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : String(error);

    console.error(
      "[INCIDENT_ROAD_NETWORK_INITIALIZATION]",
      error,
    );

    await prisma.incident.update({
      where: { id: incident.id },
      data: {
        roadNetworkStatus: "FAILED",
        roadNetworkError: message.slice(0, 1000),
      },
    });
  }
}

async function saveFacilities(
  incident: IncidentLocation,
) {
  await prisma.incident.update({
    where: { id: incident.id },
    data: {
      facilityDiscoveryStatus: "RUNNING",
      facilityDiscoveryError: null,
    },
  });

  try {
    if (
      incident.centerLatitude === null ||
      incident.centerLongitude === null
    ) {
      throw new Error("Incident has no geographic centre.");
    }

    const cacheKey = facilityCacheKey(
      incident.centerLatitude,
      incident.centerLongitude,
    );

    const cached = await prisma.geographicCache.findUnique({
      where: { cacheKey },
    });

    const cacheState = readFacilityCache(
      cached?.payload,
    );

    const cachedRefs = cacheState.sourceRefs;
    const cacheFresh = isFresh(cached?.expiresAt);

    let sourceRefs: string[] = [];
    let cacheUsed = false;
    let staleFallback = false;
    let providerError: string | null = null;

    if (
      cacheFresh &&
      cachedRefs !== null &&
      cacheState.providerUnavailable
    ) {
      sourceRefs = cachedRefs;
      cacheUsed = true;
      staleFallback = true;

      providerError =
        "The facility data provider is temporarily unavailable. The most recently saved dataset is being retained.";
    } else if (
      cacheFresh &&
      cachedRefs !== null
    ) {
      sourceRefs = cachedRefs;
      cacheUsed = true;
    } else {
      let elements: OSMElement[];

      try {
        elements = await fetchOSMFacilities(
          incident.centerLatitude,
          incident.centerLongitude,
        );
      } catch (error) {
        providerError =
          error instanceof Error
            ? error.message
            : String(error);

        const fallbackRefs = cachedRefs ?? [];

        await cacheFacilityProviderFailure(
          cacheKey,
          cached,
          fallbackRefs,
        );

        if (cachedRefs !== null) {
          sourceRefs = cachedRefs;
          staleFallback = true;
        } else {
          throw error;
        }
      }

      if (!staleFallback) {
        const seen = new Set<string>();
        const fetchedAt = new Date();

        const records = elements!.flatMap((element) => {
          const tags = element.tags ?? {};
          const point = getPoint(element);

          if (!point || !isPotentialFacility(tags)) {
            return [];
          }

          if (
            tags.shelter_type === "public_transport" ||
            tags.highway === "bus_stop"
          ) {
            return [];
          }

          const sourceRef =
            `${element.type}/${element.id}`;

          if (seen.has(sourceRef)) {
            return [];
          }

          seen.add(sourceRef);

          return [
            {
              sourceRef,
              osmType: element.type,
              osmId: String(element.id),
              name:
                tags.name || "Unnamed mapped facility",
              facilityType: facilityType(tags),
              latitude: point.lat,
              longitude: point.lon,
              operator: tags.operator ?? null,
              mappedCapacity: tags.capacity ?? null,
              tags: JSON.parse(
                JSON.stringify(tags),
              ) as Prisma.InputJsonValue,
              lastSeenAt: fetchedAt,
            },
          ];
        });

        sourceRefs = records.map(
          (record) => record.sourceRef,
        );

        for (
          let index = 0;
          index < records.length;
          index += FACILITY_WRITE_BATCH_SIZE
        ) {
          const batch = records.slice(
            index,
            index + FACILITY_WRITE_BATCH_SIZE,
          );

          await Promise.all(
            batch.map((record) =>
              prisma.geographicFacility.upsert({
                where: {
                  sourceRef: record.sourceRef,
                },

                create: record,

                update: {
                  osmType: record.osmType,
                  osmId: record.osmId,
                  name: record.name,
                  facilityType: record.facilityType,
                  latitude: record.latitude,
                  longitude: record.longitude,
                  operator: record.operator,
                  mappedCapacity: record.mappedCapacity,
                  tags: record.tags,
                  lastSeenAt: fetchedAt,
                },
              }),
            ),
          );
        }

        const payload = JSON.parse(
          JSON.stringify(sourceRefs),
        ) as Prisma.InputJsonValue;

        await prisma.geographicCache.upsert({
          where: { cacheKey },

          create: {
            cacheKey,
            kind: "FACILITIES",
            payload,
            expiresAt: new Date(
              fetchedAt.getTime() +
                PUBLIC_FACILITY_CACHE_TTL_MS,
            ),
          },

          update: {
            kind: "FACILITIES",
            payload,
            fetchedAt,
            expiresAt: new Date(
              fetchedAt.getTime() +
                PUBLIC_FACILITY_CACHE_TTL_MS,
            ),
          },
        });
      }
    }

    if (staleFallback) {
      await prisma.incident.update({
        where: { id: incident.id },
        data: {
          facilityDiscoveryStatus: "DEGRADED",
          facilityDiscoveryError:
            "Live facility discovery is temporarily unavailable. Previously saved map data is being retained.",
        },
      });

      await prisma.auditEvent.create({
        data: {
          incidentId: incident.id,
          action: "OSM_FACILITIES_STALE_CACHE_USED",
          summary:
            `${sourceRefs.length} previously saved facility references were retained because fresh discovery was unavailable.`,
          metadata: {
            count: sourceRefs.length,
            providerError,
            cacheFetchedAt: cached?.fetchedAt ?? null,
          },
        },
      });

      return;
    }

    await prisma.incident.update({
      where: { id: incident.id },
      data: {
        facilityDiscoveryStatus: "READY",
        facilityDiscoveryError: null,
        geographyUpdatedAt: new Date(),
      },
    });

    await prisma.auditEvent.create({
      data: {
        incidentId: incident.id,
        action: "OSM_FACILITIES_DISCOVERED",
        summary:
          `${sourceRefs.length} potential geographic facilities are available for review.`,
        metadata: {
          count: sourceRefs.length,
          cacheUsed,
        },
      },
    });
  } catch (error) {
    const internalMessage =
      error instanceof Error
        ? error.message
        : String(error);

    console.error(
      "[INCIDENT_FACILITY_DISCOVERY]",
      error,
    );

    const publicMessage =
      "Live facility discovery is temporarily unavailable. Retry later.";

    await prisma.incident.update({
      where: { id: incident.id },
      data: {
        facilityDiscoveryStatus: "FAILED",
        facilityDiscoveryError: publicMessage,
      },
    });

    await prisma.auditEvent.create({
      data: {
        incidentId: incident.id,
        action: "OSM_FACILITIES_DISCOVERY_FAILED",
        summary:
          "Facility discovery failed. No fresh or usable cached dataset was available.",
        metadata: {
          error: internalMessage.slice(0, 1000),
        },
      },
    });
  }
}

export async function initializeIncidentGeography(
  incidentId: string,
) {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },

    select: {
      id: true,
      centerLatitude: true,
      centerLongitude: true,
      boundsSouth: true,
      boundsWest: true,
      boundsNorth: true,
      boundsEast: true,
    },
  });

  if (!incident) {
    throw new Error("Incident not found.");
  }

  if (
    incident.centerLatitude === null ||
    incident.centerLongitude === null
  ) {
    const error =
      "This incident has no configured geographic location.";

    await prisma.incident.update({
      where: { id: incidentId },

      data: {
        roadNetworkStatus: "FAILED",
        facilityDiscoveryStatus: "FAILED",
        roadNetworkError: error,
        facilityDiscoveryError: error,
      },
    });

    return;
  }

  await Promise.all([
    saveRoadNetwork(incident),
    saveFacilities(incident),
  ]);
}



export async function discoverFacilitiesNearLocation(
  latitude: number,
  longitude: number,
  forceRefresh = false,
) {
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Invalid geographic coordinates.");
  }

// Keep the cache centre close to the actual search point. Two-decimal
// rounding displaced the query by up to ~1.1 km and dropped edge candidates.
const cacheLatitude = Number(latitude.toFixed(4));
const cacheLongitude = Number(longitude.toFixed(4));
const cacheKey = publicFacilityCacheKey(
  cacheLatitude,
  cacheLongitude,
);

  const cached = await prisma.geographicCache.findUnique({
    where: { cacheKey },
  });

  const cacheState = readFacilityCache(
    cached?.payload,
  );

  const cachedRefs = cacheState.sourceRefs;
  const cacheFresh = isFresh(cached?.expiresAt);

  if (
  cacheFresh &&
  cachedRefs !== null &&
  cacheState.providerUnavailable
) {
  return {
    sourceRefs: cachedRefs,
    cached: cachedRefs.length > 0,
    stale: true,
    providerUnavailable: true,
    providerMessage: PUBLIC_PROVIDER_UNAVAILABLE_MESSAGE,
    fetchedAt:
      cached?.fetchedAt &&
      cached.fetchedAt.getTime() > 0
        ? cached.fetchedAt.toISOString()
        : null,
  };
}

if (
  !forceRefresh &&
  cacheFresh &&
  cachedRefs !== null
) {
  return {
    sourceRefs: cachedRefs,
    cached: true,
    stale: false,
    providerUnavailable: false,
    providerMessage: null,
    fetchedAt: cached?.fetchedAt?.toISOString() ?? null,
  };
}

  let elements: OSMElement[];

  try {
   elements = await fetchOSMFacilities(
  cacheLatitude,
  cacheLongitude,
  6000,
  true,
);
  } catch (error) {
    console.error(
      "[PUBLIC_FACILITY_DISCOVERY_PROVIDER_FAILURE]",
      error,
    );

    const fallbackRefs = cachedRefs ?? [];

    await cacheFacilityProviderFailure(
      cacheKey,
      cached,
      fallbackRefs,
    );

    return {
      sourceRefs: fallbackRefs,
      cached: fallbackRefs.length > 0,
      stale: true,
      providerUnavailable: true,
      providerMessage: PUBLIC_PROVIDER_UNAVAILABLE_MESSAGE,
      fetchedAt:
        cached?.fetchedAt &&
        cached.fetchedAt.getTime() > 0
          ? cached.fetchedAt.toISOString()
          : null,
    };
  }

  const now = new Date();
  const seen = new Set<string>();

  const records = elements.flatMap((element) => {
    const tags = element.tags ?? {};
    const point = getPoint(element);

    if (!point || !isPublicShelterCandidate(tags)) {
      return [];
    }

    if (
      tags.shelter_type === "public_transport" ||
      tags.highway === "bus_stop"
    ) {
      return [];
    }

    const sourceRef =
      `${element.type}/${element.id}`;

    if (seen.has(sourceRef)) {
      return [];
    }

    seen.add(sourceRef);

    return [
      {
        sourceRef,
        osmType: element.type,
        osmId: String(element.id),
        name: tags.name || "Unnamed mapped facility",
        facilityType: facilityType(tags),
        latitude: point.lat,
        longitude: point.lon,
        operator: tags.operator ?? null,
        mappedCapacity: tags.capacity ?? null,
        tags: JSON.parse(
          JSON.stringify(tags),
        ) as Prisma.InputJsonValue,
        lastSeenAt: now,
      },
    ];
  });

  const sourceRefs = records.map(
    (record) => record.sourceRef,
  );

  for (
    let index = 0;
    index < records.length;
    index += FACILITY_WRITE_BATCH_SIZE
  ) {
    const batch = records.slice(
      index,
      index + FACILITY_WRITE_BATCH_SIZE,
    );

    await Promise.all(
      batch.map((record) =>
        prisma.geographicFacility.upsert({
          where: {
            sourceRef: record.sourceRef,
          },

          create: record,

          update: {
            osmType: record.osmType,
            osmId: record.osmId,
            name: record.name,
            facilityType: record.facilityType,
            latitude: record.latitude,
            longitude: record.longitude,
            operator: record.operator,
            mappedCapacity: record.mappedCapacity,
            tags: record.tags,
            lastSeenAt: now,
          },
        }),
      ),
    );
  }

  const payload = facilityCachePayload(
    sourceRefs,
    false,
  );

  await prisma.geographicCache.upsert({
    where: { cacheKey },

    create: {
      cacheKey,
      kind: "FACILITIES",
      payload,
      fetchedAt: now,
      expiresAt: new Date(
        now.getTime() + PUBLIC_FACILITY_CACHE_TTL_MS,
      ),
    },

    update: {
      kind: "FACILITIES",
      payload,
      fetchedAt: now,
      expiresAt: new Date(
        now.getTime() + PUBLIC_FACILITY_CACHE_TTL_MS,
      ),
    },
  });

  return {
    sourceRefs,
    cached: false,
    stale: false,
    providerUnavailable: false,
    providerMessage: null,
    fetchedAt: now.toISOString(),
  };
}