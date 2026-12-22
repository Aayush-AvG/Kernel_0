"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { distanceMeters } from "@/lib/geography/distance";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  Clock3,
  LoaderCircle,
  LocateFixed,
  MapPin,
  RefreshCw,
  Route,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";

type DiscoveryStatus =
  | "PENDING"
  | "RUNNING"
  | "READY"
  | "DEGRADED"
  | "FAILED";

type FacilityCandidate = {
  sourceRef: string;
  provider: string;
  providerLabel: string;
  providerRef: string;

  name: string;
  type: string;
  latitude: number;
  longitude: number;
  operator: string | null;
  mappedCapacity: string | null;

  lastSeenAt: string;
  stale: boolean;

  imported: boolean;
  verified: boolean;
  available: boolean;
  shelterId: string | null;
};

type CandidateCache = {
  fetchedAt: string | null;
  expiresAt: string | null;
  fresh: boolean;
  stale: boolean;
};

type DeviceLocation = {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
};

const MAX_DISTANCE_DISPLAY_ACCURACY_METERS = 250;

type CandidateResponse = {
  candidates: FacilityCandidate[];
  total: number;
  radiusMeters: number;
  discoveryStatus: DiscoveryStatus;
  discoveryError: string | null;
  refreshQueued: boolean;
  cache: CandidateCache;
};

const STATUS_LABELS: Record<DiscoveryStatus, string> = {
  PENDING: "Waiting to discover",
  RUNNING: "Discovering facilities",
  READY: "Discovery up to date",
  DEGRADED: "Using cached data",
  FAILED: "Discovery failed",
};

function formatDistance(meters: number) {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)} km`;
  }

  return `${Math.round(meters)} m`;
}

function formatDate(value: string | null) {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not available";
  }

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function getStatusClass(status: DiscoveryStatus) {
  switch (status) {
    case "READY":
      return "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300";

    case "RUNNING":
    case "PENDING":
      return "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-300";

    case "DEGRADED":
      return "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300";

    case "FAILED":
      return "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300";
  }
}

export default function FacilityDiscoveryPanel({
  incidentId,
}: {
  incidentId: string;
}) {
  const [candidates, setCandidates] = useState<FacilityCandidate[]>([]);
  const [discoveryStatus, setDiscoveryStatus] =
    useState<DiscoveryStatus>("PENDING");

  const [discoveryError, setDiscoveryError] = useState("");
  const [cache, setCache] = useState<CandidateCache | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importingRef, setImportingRef] = useState<string | null>(null);

  const [capacityByRef, setCapacityByRef] = useState<
    Record<string, string>
  >({});

  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [deviceLocation, setDeviceLocation] = useState<DeviceLocation | null>(null);
  const [gpsDistancesEnabled, setGpsDistancesEnabled] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const geolocationRequestRef = useRef(0);

  function enableDeviceDistance() {
    const requestId = ++geolocationRequestRef.current;
    setGpsDistancesEnabled(false);
    setDeviceLocation(null);
    setLocationError("");
    setLocating(true);

    if (!("geolocation" in navigator)) {
      setLocating(false);
      setLocationError("This browser does not support device location. Facility distances will remain hidden.");
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (requestId !== geolocationRequestRef.current) return;

        const accuracyMeters = Number.isFinite(position.coords.accuracy)
          ? Math.max(0, Math.round(position.coords.accuracy))
          : Infinity;

        if (
          !Number.isFinite(position.coords.latitude) ||
          !Number.isFinite(position.coords.longitude) ||
          !Number.isFinite(accuracyMeters)
        ) {
          setDeviceLocation(null);
          setGpsDistancesEnabled(false);
          setLocationError("The browser did not return a usable device location. Distances remain hidden.");
          setLocating(false);
          return;
        }

        setDeviceLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters,
        });
        setGpsDistancesEnabled(
          accuracyMeters <= MAX_DISTANCE_DISPLAY_ACCURACY_METERS,
        );
        setLocating(false);
      },
      (error) => {
        if (requestId !== geolocationRequestRef.current) return;

        const message =
          error.code === error.PERMISSION_DENIED
            ? "Device-location permission is off or denied. Enable location access in browser settings to calculate distances."
            : error.code === error.TIMEOUT
              ? "Location detection timed out. Try again when the signal is clearer."
              : "Your current device location is unavailable. Facility distances will remain hidden.";
        setDeviceLocation(null);
        setGpsDistancesEnabled(false);
        setLocationError(message);
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    );
  }

  function disableDeviceDistance() {
    geolocationRequestRef.current += 1;
    setGpsDistancesEnabled(false);
    setDeviceLocation(null);
    setLocationError("");
    setLocating(false);
  }

  useEffect(() => {
    return () => {
      geolocationRequestRef.current += 1;
    };
  }, []);

  const deviceDistanceIsReliable = Boolean(
    gpsDistancesEnabled &&
      deviceLocation &&
      Number.isFinite(deviceLocation.accuracyMeters) &&
      deviceLocation.accuracyMeters <= MAX_DISTANCE_DISPLAY_ACCURACY_METERS,
  );

  const loadCandidates = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }

      try {
        const response = await fetch(
          `/api/incidents/${encodeURIComponent(incidentId)}/shelter-candidates`,
          {
            cache: "no-store",
          },
        );

        const data = (await response.json()) as
          | CandidateResponse
          | { error?: string };

        if (!response.ok) {
          throw new Error(
            "error" in data
              ? data.error || "Unable to load facility candidates."
              : "Unable to load facility candidates.",
          );
        }

        const result = data as CandidateResponse;

        setCandidates(result.candidates ?? []);
        setDiscoveryStatus(result.discoveryStatus);
        setDiscoveryError(result.discoveryError ?? "");
        setCache(result.cache ?? null);

        if (result.refreshQueued) {
          setNotice(
            "Facility data was stale. A fresh geographic discovery has been queued.",
          );
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load facility candidates.",
        );
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [incidentId],
  );

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  useEffect(() => {
    if (discoveryStatus !== "RUNNING") {
      return;
    }

    const interval = setInterval(() => {
      void loadCandidates(true);
    }, 5000);

    return () => clearInterval(interval);
  }, [discoveryStatus, loadCandidates]);

  async function refreshDiscovery() {
    if (refreshing || discoveryStatus === "RUNNING") {
      return;
    }

    setRefreshing(true);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/incidents/${encodeURIComponent(incidentId)}/geography`,
        {
          method: "POST",
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to refresh geographic data.",
        );
      }

      if (data.queued) {
        setDiscoveryStatus("RUNNING");
        setNotice(
          "Geographic refresh queued. Candidate results will update automatically.",
        );
      } else {
        setNotice(
          data.message || "Geographic discovery is already running.",
        );
      }

      await loadCandidates(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to refresh geographic data.",
      );
    } finally {
      setRefreshing(false);
    }
  }

  async function importCandidate(candidate: FacilityCandidate) {
    if (candidate.imported || importingRef) {
      return;
    }

    const rawCapacity = capacityByRef[candidate.sourceRef] ?? "";
    const capacity = Number(rawCapacity);

    if (
      !Number.isInteger(capacity) ||
      capacity <= 0 ||
      capacity > 100000
    ) {
      setError(
        `Enter a valid whole-number capacity for ${candidate.name}.`,
      );
      return;
    }

    setImportingRef(candidate.sourceRef);
    setError("");
    setNotice("");

    try {
      const response = await fetch(
        `/api/incidents/${encodeURIComponent(incidentId)}/shelter-candidates`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            sourceRef: candidate.sourceRef,
            capacity,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Unable to import this facility.",
        );
      }

      setCapacityByRef((current) => ({
        ...current,
        [candidate.sourceRef]: "",
      }));

      setNotice(
        `${candidate.name} was added to the shelter registry as unverified and unavailable.`,
      );

      await loadCandidates(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to import this facility.",
      );
    } finally {
      setImportingRef(null);
    }
  }

  const filteredCandidates = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) {
      return candidates;
    }

    return candidates.filter((candidate) =>
      [
        candidate.name,
        candidate.type,
        candidate.operator ?? "",
        candidate.providerLabel,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [candidates, search]);

  const importedCount = candidates.filter(
    (candidate) => candidate.imported,
  ).length;

  const unimportedCount = candidates.length - importedCount;

  const discoveryIsRunning =
    discoveryStatus === "RUNNING" ||
    discoveryStatus === "PENDING";

  return (
    <section className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
            <Building2 size={14} />
            Geographic facility discovery
          </div>

          <h2 className="mt-2 text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
            Nearby facility candidates
          </h2>

          <p className="mt-1 max-w-2xl text-sm leading-6 text-zinc-500 dark:text-zinc-400">
            Potential shelters and healthcare facilities — including hospitals,
            clinics, healthcare centres and health posts — discovered around this
            incident. Import candidates for operator review before using them in
            an evacuation plan.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={enableDeviceDistance}
            disabled={locating}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-100 disabled:cursor-wait disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            {locating ? <LoaderCircle size={15} className="animate-spin" /> : <LocateFixed size={15} />}
            {locating ? "Locating..." : deviceLocation ? "Refresh GPS" : "Enable GPS distance"}
          </button>

          {gpsDistancesEnabled && (
            <button
              type="button"
              onClick={disableDeviceDistance}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900"
            >
              Turn off distance
            </button>
          )}

          <button
            type="button"
            onClick={() => void refreshDiscovery()}
            disabled={refreshing || discoveryIsRunning}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-900"
          >
            {refreshing || discoveryIsRunning ? (
              <LoaderCircle size={15} className="animate-spin" />
            ) : (
              <RefreshCw size={15} />
            )}
            {discoveryIsRunning ? "Discovering..." : "Refresh discovery"}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${getStatusClass(discoveryStatus)}`}
        >
          {discoveryStatus === "RUNNING" ? (
            <LoaderCircle size={12} className="animate-spin" />
          ) : discoveryStatus === "READY" ? (
            <Check size={12} />
          ) : discoveryStatus === "FAILED" ? (
            <AlertCircle size={12} />
          ) : (
            <Clock3 size={12} />
          )}

          {STATUS_LABELS[discoveryStatus]}
        </span>

        <span className="text-xs text-zinc-500">
          5 km incident radius
        </span>

        <span className="text-xs text-zinc-500">
          {candidates.length} candidates
        </span>
      </div>

      {!deviceLocation && !locationError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <p>GPS is off — distance is hidden. Enable GPS to calculate each facility's distance from your actual device location. The incident centre is not used as your personal location.</p>
        </div>
      )}

      {locationError && (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <p>{locationError}</p>
        </div>
      )}

      {deviceLocation && (
        <div className={`flex items-start gap-2 rounded-xl border px-3 py-3 text-sm ${deviceDistanceIsReliable ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-200" : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200"}`}>
          {deviceDistanceIsReliable ? <Check size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
          <p>
            Device location: {deviceLocation.latitude.toFixed(5)}, {deviceLocation.longitude.toFixed(5)} · accuracy ±{formatDistance(deviceLocation.accuracyMeters)}.
            {deviceDistanceIsReliable
              ? " Distances are calculated from this browser-reported device location. Check the coordinates against your actual location before relying on them."
              : " Distances remain hidden because this location fix is too imprecise."}
          </p>
        </div>
      )}

      {discoveryError && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-medium">
              Facility discovery needs another refresh.
            </p>
            <p className="mt-1 text-xs leading-5 opacity-90">
              Previously saved records remain visible. Check the coverage before assigning a site.
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
        >
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-200"
        >
          <Check size={16} className="mt-0.5 shrink-0" />
          {notice}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <DiscoveryMetric
          label="Discovered"
          value={candidates.length}
          detail="Facilities in this area"
        />
        <DiscoveryMetric
          label="Awaiting import"
          value={unimportedCount}
          detail="Candidates not registered"
        />
        <DiscoveryMetric
          label="Imported"
          value={importedCount}
          detail="Present in shelter registry"
        />
      </div>

      <div className="flex flex-col gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search
            size={15}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
          />

          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, type or source..."
            aria-label="Search facility candidates"
            className="w-full rounded-xl border border-zinc-200 bg-transparent py-2.5 pl-9 pr-3 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-zinc-400 focus:ring-2 focus:ring-zinc-500/10 dark:border-zinc-700 dark:text-zinc-100"
          />
        </div>

        {cache?.fetchedAt && (
          <div className="text-xs text-zinc-500">
            Updated {formatDate(cache.fetchedAt)}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-200 px-5 py-12 text-sm text-zinc-500 dark:border-zinc-800">
          <LoaderCircle size={16} className="animate-spin" />
          Loading discovered facilities...
        </div>
      ) : filteredCandidates.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 px-5 py-12 text-center dark:border-zinc-700">
          <MapPin
            size={25}
            className="mx-auto text-zinc-400"
          />

          <h3 className="mt-3 font-medium text-zinc-900 dark:text-zinc-100">
            {search
              ? "No matching facilities"
              : discoveryIsRunning
                ? "Discovery is running"
                : "No mapped locations in this incident area yet"}
          </h3>

          <p className="mx-auto mt-1 max-w-lg text-sm leading-6 text-zinc-500">
            {search
              ? "Try a different name, facility type or source."
              : discoveryIsRunning
                ? "Checking the surrounding area for mapped facilities."
                : "Try refreshing the area or add an operator-verified shelter. Mapped locations are candidates, not confirmation that a site is open or ready to receive people."}
          </p>
        </div>
      ) : (
        <div className="grid gap-3 xl:grid-cols-2">
          {filteredCandidates.map((candidate) => (
            <article
              key={candidate.sourceRef}
              className="min-w-0 rounded-xl border border-zinc-200 p-4 transition hover:border-zinc-300 dark:border-zinc-800 dark:hover:border-zinc-700"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="wrap-break-word font-semibold text-zinc-950 dark:text-zinc-100">
                      {candidate.name}
                    </h3>

                    {candidate.imported && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                        <Check size={11} />
                        Imported
                      </span>
                    )}

                    {candidate.stale && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                        Stale source record
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-sm text-zinc-500">
                    {candidate.type}
                  </p>
                </div>

                <span className="flex shrink-0 flex-col items-end rounded-lg bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                  <strong>
                    {deviceDistanceIsReliable && deviceLocation
                      ? formatDistance(distanceMeters(deviceLocation.latitude, deviceLocation.longitude, candidate.latitude, candidate.longitude))
                      : "—"}
                  </strong>
                  <small className="mt-0.5 text-[10px] font-normal text-zinc-500 dark:text-zinc-400">
                    {deviceDistanceIsReliable ? "from your device" : deviceLocation ? "GPS accuracy too low" : "GPS off · enable to calculate"}
                  </small>
                </span>
              </div>

              <div className="mt-4 grid gap-2 text-xs text-zinc-500 sm:grid-cols-2">
                <div className="flex min-w-0 items-start gap-2">
                  <MapPin size={13} className="mt-0.5 shrink-0" />
                  <span className="break-all">
                    {candidate.latitude.toFixed(5)},{" "}
                    {candidate.longitude.toFixed(5)}
                  </span>
                </div>

                <div className="flex min-w-0 items-start gap-2">
                  <Building2 size={13} className="mt-0.5 shrink-0" />
                  <span className="wrap-break-word">
                    {candidate.operator || "Operator not mapped"}
                  </span>
                </div>

                <div className="flex min-w-0 items-start gap-2">
                  <ShieldCheck size={13} className="mt-0.5 shrink-0" />
                  <span>{candidate.providerLabel}</span>
                </div>

                <div className="flex min-w-0 items-start gap-2">
                  <Clock3 size={13} className="mt-0.5 shrink-0" />
                  <span>
                    Seen {formatDate(candidate.lastSeenAt)}
                  </span>
                </div>
              </div>

              {candidate.mappedCapacity && (
                <p className="mt-3 rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400">
                  Mapped capacity: {candidate.mappedCapacity}. This
                  value is informational and has not been verified.
                </p>
              )}

              <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <Link
                  href={`/roads?incidentId=${encodeURIComponent(incidentId)}`}
                  className="inline-flex min-h-9 items-center gap-1.5 text-xs font-semibold text-zinc-700 underline decoration-zinc-300 underline-offset-4 hover:text-zinc-950 dark:text-zinc-300 dark:decoration-zinc-700 dark:hover:text-zinc-100"
                >
                  View incident road network
                  <Route size={13} />
                </Link>

                {candidate.imported ? (
                  <div className="text-right text-xs text-zinc-500">
                    {candidate.verified
                      ? candidate.available
                        ? "Verified and available"
                        : "Verified but unavailable"
                      : "Awaiting operator verification"}
                  </div>
                ) : (
                  <div className="flex w-full flex-col gap-2 sm:w-auto sm:min-w-52">
                    <label className="space-y-1 text-xs text-zinc-500">
                      <span>Operational capacity</span>

                      <div className="relative">
                        <Users
                          size={14}
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                        />

                        <input
                          type="number"
                          min={1}
                          max={100000}
                          step={1}
                          inputMode="numeric"
                          value={
                            capacityByRef[candidate.sourceRef] ?? ""
                          }
                          onChange={(event) =>
                            setCapacityByRef((current) => ({
                              ...current,
                              [candidate.sourceRef]: event.target.value,
                            }))
                          }
                          aria-label={`Operational capacity for ${candidate.name}`}
                          placeholder="Enter capacity"
                          className="w-full rounded-lg border border-zinc-200 bg-transparent py-2 pl-9 pr-3 text-sm text-zinc-900 outline-none focus:border-zinc-400 focus:ring-2 focus:ring-zinc-500/10 dark:border-zinc-700 dark:text-zinc-100"
                        />
                      </div>
                    </label>

                    <button
                      type="button"
                      onClick={() => void importCandidate(candidate)}
                      disabled={
                        importingRef !== null ||
                        !Number.isInteger(
                          Number(
                            capacityByRef[candidate.sourceRef] ?? "",
                          ),
                        ) ||
                        Number(
                          capacityByRef[candidate.sourceRef] ?? "",
                        ) <= 0
                      }
                      className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
                    >
                      {importingRef === candidate.sourceRef ? (
                        <LoaderCircle
                          size={14}
                          className="animate-spin"
                        />
                      ) : (
                        <Check size={14} />
                      )}

                      {importingRef === candidate.sourceRef
                        ? "Importing..."
                        : "Import for review"}
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {candidates.length > 0 && (
        <div className="flex flex-wrap items-start justify-between gap-3 border-t border-zinc-100 pt-4 text-xs text-zinc-500 dark:border-zinc-800">
          <p>
            Showing {filteredCandidates.length} of {candidates.length}{" "}
            nearby candidates.
          </p>

          <p>
            Imported facilities remain unavailable until an operator
            verifies and activates them.
          </p>
        </div>
      )}

      {cache?.expiresAt && (
        <p className="text-[11px] text-zinc-400">
          Dataset cache expiry: {formatDate(cache.expiresAt)}
        </p>
      )}
    </section>
  );
}

function DiscoveryMetric({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/50">
      <p className="text-xs text-zinc-500">{label}</p>

      <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-100">
        {value.toLocaleString("en-US")}
      </p>

      <p className="mt-1 text-xs text-zinc-500">{detail}</p>
    </div>
  );
}