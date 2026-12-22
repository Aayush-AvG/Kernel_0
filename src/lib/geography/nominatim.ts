import "server-only";

import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const REQUEST_INTERVAL_MS = 1100;

const NOMINATIM_BASE_URL = (
  process.env.NOMINATIM_BASE_URL ??
  "https://nominatim.openstreetmap.org"
).replace(/\/+$/, "");

const USER_AGENT =
  process.env.NOMINATIM_USER_AGENT ??
  "Kernel0/1.0 (Global emergency response coordination)";

type NominatimAddress = Record<string, string | undefined>;

type NominatimPlace = {
  place_id?: number | string;
  lat: string;
  lon: string;
  display_name: string;
  category?: string;
  class?: string;
  type?: string;
  address?: NominatimAddress;
};

export type GeographicPlace = {
  id: string;
  displayName: string;
  latitude: number;
  longitude: number;
  category: string | null;
  type: string | null;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  region: string | null;
};

type CachedResult<T> = {
  value: T;
  cached: boolean;
  stale: boolean;
};

// Process-level serialization protects the public Nominatim endpoint
// during normal single-instance development.
// Use a shared limiter or a dedicated provider at deployment scale.
let requestQueue: Promise<unknown> = Promise.resolve();
let lastRequestStartedAt = 0;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function limitedNominatimRequest<T>(
  url: string,
): Promise<T> {
  const task = requestQueue.then(async () => {
    const wait = Math.max(
      0,
      REQUEST_INTERVAL_MS -
        (Date.now() - lastRequestStartedAt),
    );

    if (wait > 0) await sleep(wait);

    lastRequestStartedAt = Date.now();

    const response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "Accept-Language": "en",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });

    const body = await response.text();

    if (!response.ok) {
      throw new Error(
        `Geocoding provider returned HTTP ${response.status}: ${body.slice(0, 180)}`,
      );
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(body);
    } catch {
      throw new Error(
        "Geocoding provider returned an invalid JSON response.",
      );
    }

    return parsed as T;
  });

  requestQueue = task.then(
    () => undefined,
    () => undefined,
  );

  return task;
}

function cacheKey(prefix: string, value: string) {
  const hash = createHash("sha256")
    .update(value)
    .digest("hex");

  return `geocoding:${prefix}:${hash}`;
}

function mapPlace(raw: NominatimPlace): GeographicPlace | null {
  const latitude = Number(raw.lat);
  const longitude = Number(raw.lon);

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    return null;
  }

  const address = raw.address ?? {};

  return {
    id: String(raw.place_id ?? `${latitude}:${longitude}`),
    displayName: raw.display_name || "Unnamed location",
    latitude,
    longitude,
    category: raw.category ?? raw.class ?? null,
    type: raw.type ?? null,
    countryCode: address.country_code?.toLowerCase() ?? null,
    countryName: address.country ?? null,
    city:
      address.city ??
      address.town ??
      address.village ??
      address.municipality ??
      address.hamlet ??
      address.suburb ??
      null,
    region:
      address.state ??
      address.province ??
      address.region ??
      address.county ??
      null,
  };
}

async function getCachedOrFetch<T>(
  key: string,
  fetcher: () => Promise<T>,
): Promise<CachedResult<T>> {
  const cached = await prisma.geographicCache.findUnique({
    where: { cacheKey: key },
  });

  const stored = cached?.payload as
    | { value?: T }
    | null
    | undefined;

  const hasCachedValue =
    Boolean(stored && Object.prototype.hasOwnProperty.call(stored, "value"));

  if (
    cached &&
    isFresh(cached.expiresAt) &&
    hasCachedValue
  ) {
    return {
      value: stored!.value as T,
      cached: true,
      stale: false,
    };
  }

  try {
    const value = await fetcher();

    const payload = JSON.parse(
      JSON.stringify({ value }),
    ) as Prisma.InputJsonValue;

    await prisma.geographicCache.upsert({
      where: { cacheKey: key },
      create: {
        cacheKey: key,
        kind: "GEOCODING",
        payload,
        expiresAt: new Date(Date.now() + CACHE_TTL_MS),
      },
      update: {
        kind: "GEOCODING",
        payload,
        fetchedAt: new Date(),
        expiresAt: new Date(Date.now() + CACHE_TTL_MS),
      },
    });

    return {
      value,
      cached: false,
      stale: false,
    };
  } catch (error) {
    if (cached && hasCachedValue) {
      return {
        value: stored!.value as T,
        cached: true,
        stale: true,
      };
    }

    throw error;
  }
}

function isFresh(expiresAt: Date | null) {
  return Boolean(
    expiresAt && expiresAt.getTime() > Date.now(),
  );
}

export async function searchLocations(
  query: string,
  limit = 8,
) {
  const normalized = query.trim().replace(/\s+/g, " ");

  if (normalized.length < 2) {
    throw new Error("Enter at least two characters.");
  }

  const key = cacheKey(
    "search",
    `${normalized.toLowerCase()}:${limit}`,
  );

  return getCachedOrFetch<GeographicPlace[]>(key, async () => {
    const url = new URL(`${NOMINATIM_BASE_URL}/search`);

    url.searchParams.set("q", normalized);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", String(limit));

    const email = process.env.NOMINATIM_CONTACT_EMAIL;
    if (email) url.searchParams.set("email", email);

    const raw = await limitedNominatimRequest<unknown>(
      url.toString(),
    );

    if (!Array.isArray(raw)) {
      throw new Error(
        "Location search returned an unexpected response.",
      );
    }

    return raw
      .map((item) => mapPlace(item as NominatimPlace))
      .filter(
        (item): item is GeographicPlace => item !== null,
      );
  });
}

export async function reverseLocation(
  latitude: number,
  longitude: number,
) {
  const roundedLatitude = latitude.toFixed(5);
  const roundedLongitude = longitude.toFixed(5);

  const key = cacheKey(
    "reverse",
    `${roundedLatitude}:${roundedLongitude}`,
  );

  return getCachedOrFetch<GeographicPlace | null>(
    key,
    async () => {
      const url = new URL(`${NOMINATIM_BASE_URL}/reverse`);

      url.searchParams.set("lat", roundedLatitude);
      url.searchParams.set("lon", roundedLongitude);
      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("addressdetails", "1");
      url.searchParams.set("zoom", "18");

      const raw = await limitedNominatimRequest<
        NominatimPlace | { error?: string }
      >(url.toString());

      if (
        !("lat" in raw) ||
        !("lon" in raw)
      ) {
        return null;
      }

      return mapPlace(raw);
    },
  );
}