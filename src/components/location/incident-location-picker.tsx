"use client";

import { useState } from "react";
import {
  AlertCircle,
  Check,
  Crosshair,
  LoaderCircle,
  MapPin,
  Search,
  LocateFixed,
} from "lucide-react";

import IncidentLocationMap from "./incident-location-map";

export type IncidentLocationValue = {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;

  source: "SEARCH" | "GPS" | "MAP";

  displayName: string | null;
  countryCode: string | null;
  countryName: string | null;
  city: string | null;
  region: string | null;
};

type SearchResult = {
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

type Props = {
  value: IncidentLocationValue | null;
  onChange: (value: IncidentLocationValue) => void;
};

function fromSearchResult(
  place: SearchResult,
): IncidentLocationValue {
  return {
    latitude: place.latitude,
    longitude: place.longitude,
    accuracyMeters: null,
    source: "SEARCH",
    displayName: place.displayName,
    countryCode: place.countryCode,
    countryName: place.countryName,
    city: place.city,
    region: place.region,
  };
}

function geoErrorMessage(code: number) {
  switch (code) {
    case 1:
      return "Location permission was denied. Allow location access in your browser settings.";
    case 2:
      return "Your device could not determine its position. Check location services and try again.";
    case 3:
      return "GPS detection timed out. Try again or select the location on the map.";
    default:
      return "Unable to determine your current location.";
  }
}

export default function IncidentLocationPicker({
  value,
  onChange,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function searchLocation() {

    const cleanQuery = query.trim();

    if (cleanQuery.length < 2) {
      setError("Enter at least two characters to search.");
      return;
    }

    setSearching(true);
    setError(null);
    setNotice(null);
    setResults([]);

    try {
      const response = await fetch(
        `/api/geography/search?q=${encodeURIComponent(cleanQuery)}`,
        {
          method: "GET",
          cache: "no-store",
          headers: { Accept: "application/json" },
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Location search failed.",
        );
      }

      setResults(data.results ?? []);

      if (data.stale) {
        setNotice(
          "Showing previously cached search results because the provider is temporarily unavailable.",
        );
      } else if (!data.results?.length) {
        setNotice(
          "No matching mapped place was found. You can still select the exact point on the map.",
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Location search is unavailable.",
      );
    } finally {
      setSearching(false);
    }
  }

  function selectPlace(place: SearchResult) {
    onChange(fromSearchResult(place));
    setResults([]);
    setError(null);
    setNotice(null);
    setQuery(place.displayName);
  }

  async function resolveNearestPlace(
    latitude: number,
    longitude: number,
  ) {
    const response = await fetch(
      `/api/geography/reverse?lat=${latitude}&lon=${longitude}`,
      { cache: "no-store" },
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data.error || "Unable to identify the nearest place.",
      );
    }

    return data.place as SearchResult | null;
  }

  async function detectLocation() {
    setError(null);
    setNotice(null);
    setLocating(true);

    if (!navigator.geolocation) {
      setError(
        "This browser does not support location detection.",
      );
      setLocating(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const accuracyMeters = position.coords.accuracy;

        const selected: IncidentLocationValue = {
          latitude,
          longitude,
          accuracyMeters,
          source: "GPS",
          displayName: null,
          countryCode: null,
          countryName: null,
          city: null,
          region: null,
        };

        // Save the coordinates immediately. Reverse geocoding
        // must never be required for GPS selection.
        onChange(selected);

        try {
          const place = await resolveNearestPlace(
            latitude,
            longitude,
          );

          if (place) {
            onChange({
              ...selected,
              displayName: place.displayName,
              countryCode: place.countryCode,
              countryName: place.countryName,
              city: place.city,
              region: place.region,
            });

            setNotice(
              "Device coordinates detected and nearest mapped place identified.",
            );
          } else {
            setNotice(
              "GPS coordinates detected. No nearby mapped address was found, but the coordinates are valid.",
            );
          }
        } catch {
          setNotice(
            "GPS coordinates detected. Place-name lookup is unavailable; the coordinates can still be used.",
          );
        } finally {
          setLocating(false);
        }
      },
      (geoError) => {
        setError(geoErrorMessage(geoError.code));
        setLocating(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 25000,
        maximumAge: 15000,
      },
    );
  }

  function selectMapPoint(point: {
    latitude: number;
    longitude: number;
  }) {
    const selected: IncidentLocationValue = {
      latitude: point.latitude,
      longitude: point.longitude,
      accuracyMeters: null,
      source: "MAP",
      displayName: null,
      countryCode: null,
      countryName: null,
      city: null,
      region: null,
    };

    onChange(selected);
    setError(null);
    setNotice(
      "Map coordinates selected. Resolve the nearest place name if useful, or use the coordinates directly.",
    );
  }

  async function resolveMapPoint() {
    if (!value) return;

    setResolving(true);
    setError(null);

    try {
      const place = await resolveNearestPlace(
        value.latitude,
        value.longitude,
      );

      if (!place) {
        setNotice(
          "No mapped place name was found. The coordinates remain valid.",
        );
        return;
      }

      onChange({
        ...value,
        displayName: place.displayName,
        countryCode: place.countryCode,
        countryName: place.countryName,
        city: place.city,
        region: place.region,
      });

      setNotice("Nearest mapped place identified.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Place lookup failed.",
      );
    } finally {
      setResolving(false);
    }
  }

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
          Incident location
        </h3>
        <p className="mt-1 text-xs leading-5 text-stone-500 dark:text-zinc-400">
          Search globally, detect the device position or select
          the incident directly on the map.
        </p>
      </div>

      <div role="search" className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-stone-400"
          />

          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void searchLocation();
              }
            }}
            placeholder="Search town, village, landmark or address"
            maxLength={180}
            className="h-11 w-full rounded-lg border border-stone-200 bg-white pl-9 pr-3 text-sm text-stone-900 outline-none transition focus:border-stone-400 focus:ring-2 focus:ring-stone-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-zinc-800"
          />
        </div>

        <button
          type="button"
          onClick={() => void searchLocation()}
          disabled={searching}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800 transition hover:bg-stone-100 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          {searching ? (
            <LoaderCircle size={15} className="animate-spin" />
          ) : (
            <Search size={15} />
          )}
          Search
        </button>

        <button
          type="button"
          onClick={detectLocation}
          disabled={locating}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          {locating ? (
            <LoaderCircle size={15} className="animate-spin" />
          ) : (
            <LocateFixed size={15} />
          )}
          Detect location
        </button>
      </div>

      {results.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-stone-200 dark:border-zinc-700">
          {results.map((place) => (
            <button
              type="button"
              key={place.id}
              onClick={() => selectPlace(place)}
              className="flex w-full items-start gap-3 border-b border-stone-100 px-3 py-3 text-left last:border-0 hover:bg-stone-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
            >
              <MapPin
                size={16}
                className="mt-0.5 shrink-0 text-stone-500"
              />

              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-stone-800 dark:text-zinc-200">
                  {place.displayName}
                </span>
                <span className="mt-1 block text-xs text-stone-500 dark:text-zinc-400">
                  {place.type ?? "Mapped place"}
                  {" · "}
                  {place.latitude.toFixed(5)},{" "}
                  {place.longitude.toFixed(5)}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-stone-600 dark:text-zinc-400">
          Click anywhere on the map to place the incident marker.
        </span>

        <span className="inline-flex items-center gap-1.5 text-[11px] text-stone-400">
          <Crosshair size={13} />
          Global coordinates
        </span>
      </div>

      <IncidentLocationMap
        position={value}
        onSelect={selectMapPoint}
      />

      {value && (
        <div className="rounded-lg border border-stone-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Check
                  size={15}
                  className="text-emerald-600"
                />
                <strong className="text-sm text-stone-900 dark:text-zinc-100">
                  Location selected
                </strong>
              </div>

              {value.displayName && (
                <p className="mt-2 text-xs leading-5 text-stone-600 dark:text-zinc-300">
                  {value.displayName}
                </p>
              )}

              <p className="mt-2 font-mono text-xs tabular-nums text-stone-500 dark:text-zinc-400">
                {value.latitude.toFixed(6)},{" "}
                {value.longitude.toFixed(6)}
              </p>

              {value.accuracyMeters !== null && (
                <p className="mt-1 text-xs text-stone-500 dark:text-zinc-400">
                  Reported GPS accuracy: approximately{" "}
                  {Math.round(value.accuracyMeters)} m
                </p>
              )}

              <p className="mt-1 text-[10px] uppercase tracking-wider text-stone-400">
                Selected by {value.source.toLowerCase()}
              </p>
            </div>

            {!value.displayName && (
              <button
                type="button"
                onClick={resolveMapPoint}
                disabled={resolving}
                className="inline-flex h-9 items-center gap-2 rounded-md border border-stone-200 px-3 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                {resolving ? (
                  <LoaderCircle
                    size={13}
                    className="animate-spin"
                  />
                ) : (
                  <MapPin size={13} />
                )}
                Resolve place name
              </button>
            )}
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs leading-5 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
        >
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {notice && (
        <p
          role="status"
          className="text-xs leading-5 text-stone-500 dark:text-zinc-400"
        >
          {notice}
        </p>
      )}
    </section>
  );
}