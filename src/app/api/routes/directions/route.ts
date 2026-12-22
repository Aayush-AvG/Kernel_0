
import { NextResponse } from "next/server";
import { z } from "zod";

const coordinate = z.number().finite();

const routeRequestSchema = z.object({
  origin: z.object({
    latitude: coordinate.min(-90).max(90),
    longitude: coordinate.min(-180).max(180),
  }),
  destination: z.object({
    latitude: coordinate.min(-90).max(90),
    longitude: coordinate.min(-180).max(180),
  }),
});

// Respect the public OSRM demo service's request policy.
// Use a dedicated routing service for production traffic.
let routeRequestQueue: Promise<unknown> = Promise.resolve();
let lastRouteRequestStartedAt = 0;

function sleep(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function requestOsrm(url: string) {
  const task = routeRequestQueue.then(async () => {
    const wait = Math.max(
      0,
      1100 - (Date.now() - lastRouteRequestStartedAt),
    );

    if (wait > 0) await sleep(wait);

    lastRouteRequestStartedAt = Date.now();

    return fetch(url, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(18000),
    });
  });

  routeRequestQueue = task.then(
    () => undefined,
    () => undefined,
  );

  return task;
}

type OsrmResponse = {
  code?: string;
  message?: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: {
      coordinates: [number, number][];
      type: "LineString";
    };
  }>;
};

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = routeRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Choose a valid origin and destination." },
        { status: 400 },
      );
    }

    const { origin, destination } = parsed.data;

    const averageLatitude =
      ((origin.latitude + destination.latitude) / 2) *
      Math.PI / 180;

    const directDistanceKm = Math.hypot(
      (destination.longitude - origin.longitude) *
        111.32 * Math.cos(averageLatitude),
      (destination.latitude - origin.latitude) * 110.57,
    );

    if (directDistanceKm < 0.02) {
      return NextResponse.json(
        { error: "Origin and destination are too close to calculate a route." },
        { status: 400 },
      );
    }

    const baseUrl = (
      process.env.OSRM_BASE_URL ??
      "https://router.project-osrm.org"
    ).replace(/\/+$/, "");

    const coordinates =
      `${origin.longitude},${origin.latitude};` +
      `${destination.longitude},${destination.latitude}`;

    const url =
      `${baseUrl}/route/v1/driving/${coordinates}` +
      "?overview=full&geometries=geojson&steps=false&alternatives=false";

    const response = await requestOsrm(url);

    if (!response.ok) {
      return NextResponse.json(
        {
          error: `The road-routing service is temporarily unavailable (${response.status}).`,
        },
        { status: 503 },
      );
    }

    const data = (await response.json()) as OsrmResponse;
    const route = data.routes?.[0];

    if (
      data.code !== "Ok" ||
      !route ||
      route.geometry.coordinates.length < 2
    ) {
      return NextResponse.json(
        {
          error:
            data.message ??
            "No drivable road route was found between these locations.",
        },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        distanceMeters: Math.round(route.distance),
        durationSeconds: Math.round(route.duration),
        geometry: route.geometry.coordinates,
        provider: "OSRM / OpenStreetMap road data",
        disclaimer:
          "General road-route preview only. This route does not include Kernel0 incident closures, live hazards, road permissions, or confirmed facility availability.",
      },
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    console.error("[PUBLIC_ROUTE_DIRECTIONS]", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Unable to calculate this route.",
      },
      { status: 503 },
    );
  }
}
