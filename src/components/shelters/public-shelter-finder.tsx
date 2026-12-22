
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Building2,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  LocateFixed,
  LoaderCircle,
  MapPin,
  Navigation,
  RefreshCw,
  Route,
  Search,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";

import { PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS } from "@/lib/geography/constants";
import { distanceMeters } from "@/lib/geography/distance";

type ShelterPocketMapProps = {
  center: { latitude: number; longitude: number; label: string; kind: "current" | "searched" } | null;
  deviceLocation: { latitude: number; longitude: number; accuracyMeters?: number } | null;
  facilities: Array<{ sourceRef: string; name: string; type: string; latitude: number; longitude: number }>;
  radiusMeters: number;
};

const ShelterPocketMap = dynamic<ShelterPocketMapProps>(
  () => import("./shelter-pocket-map-client").then((module) => module.default),
  {
    ssr: false,
    loading: () => (
      <div className="aspect-square min-h-70 animate-pulse rounded-xl border border-(--line) bg-(--surface-muted)" aria-label="Loading local map" />
    ),
  },
);

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

type LocationTarget = {
  latitude: number;
  longitude: number;
  label: string;
  kind: "current" | "searched";
  accuracyMeters?: number;
};

type SearchPlace = {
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

type ShelterCandidate = {
  id: string;
  sourceRef: string;
  name: string;
  type: string;
  latitude: number;
  longitude: number;
  operator: string | null;
  mappedCapacity: string | null;
  source: string;
  lastSeenAt: string;
  openingHours: string | null;
  access: string | null;
  availabilityStatus: "UNVERIFIED";
  savedAt?: string;
  savedAtLocation?: string;
  savedAtLocationKind?: LocationTarget["kind"] | null;
  savedAtLocationAccuracyMeters?: number | null;
};

type ShelterBookmark = ShelterCandidate & {
  savedAt: string;
  savedAtLocation: string;
};

type Pagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasPreviousPage: boolean;
  hasNextPage: boolean;
};

type DiscoveryState = {
  cached: boolean;
  stale: boolean;
  providerUnavailable: boolean;
  providerMessage: string | null;
  fetchedAt: string | null;
};

type DiscoveryResponse = {
  results: ShelterCandidate[];
  mapResults: ShelterCandidate[];
  pagination: Pagination;
  discovery: DiscoveryState & {
    providerError?: string | null;
    providerMessage?: string | null;
  };
};

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const PAGE_SIZE = 5;

const MAX_DISTANCE_DISPLAY_ACCURACY_METERS = 250;

const BOOKMARK_STORAGE_KEY = "kernel0:shelter-bookmarks:v1";

const GPS_PAUSED_STORAGE_KEY =
  "kernel0:device-location-paused:v1";

const EMPTY_PAGINATION: Pagination = {
  page: 1,
  pageSize: PAGE_SIZE,
  total: 0,
  totalPages: 1,
  hasPreviousPage: false,
  hasNextPage: false,
};

const EMPTY_DISCOVERY: DiscoveryState = {
  cached: false,
  stale: false,
  providerUnavailable: false,
  providerMessage: null,
  fetchedAt: null,
};

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function formatDistance(meters: number): string {
  if (!Number.isFinite(meters)) return "—";

  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }

  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Not recorded";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Not recorded";
  }

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatType(value: string | null | undefined): string {
  if (!value?.trim()) return "Facility";

  return value
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function getCandidateName(candidate: ShelterCandidate): string {
  const name = candidate.name?.trim();

  if (
    name &&
    !/^(unnamed mapped facility|unnamed facility|unknown facility|unknown)$/i.test(
      name,
    )
  ) {
    return name;
  }

  if (candidate.operator?.trim()) {
    return candidate.operator.trim();
  }

  return `${formatType(candidate.type)} candidate`;
}

function normalizeSearchPlaces(payload: unknown): SearchPlace[] {
  if (!payload || typeof payload !== "object") {
    return [];
  }

  const data = payload as {
    results?: unknown[];
    places?: unknown[];
  };

  const records = Array.isArray(data.results)
    ? data.results
    : Array.isArray(data.places)
      ? data.places
      : [];

  return records
    .map((record, index): SearchPlace | null => {
      if (!record || typeof record !== "object") return null;

      const item = record as Record<string, unknown>;

      const latitude = Number(item.latitude ?? item.lat);

      const longitude = Number(
        item.longitude ?? item.lon ?? item.lng,
      );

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

      const displayName = String(
        item.displayName ??
          item.display_name ??
          item.name ??
          "Selected location",
      );

      return {
        id: String(
          item.id ??
            item.place_id ??
            `${latitude}:${longitude}:${index}`,
        ),
        displayName,
        latitude,
        longitude,
        category:
          typeof item.category === "string"
            ? item.category
            : null,
        type:
          typeof item.type === "string"
            ? item.type
            : null,
        countryCode:
          typeof item.countryCode === "string"
            ? item.countryCode
            : typeof item.country_code === "string"
              ? item.country_code
              : null,
        countryName:
          typeof item.countryName === "string"
            ? item.countryName
            : typeof item.country === "string"
              ? item.country
              : null,
        city:
          typeof item.city === "string"
            ? item.city
            : null,
        region:
          typeof item.region === "string"
            ? item.region
            : null,
      };
    })
    .filter((place): place is SearchPlace => place !== null);
}

function normalizeDiscovery(
  value: Partial<DiscoveryResponse["discovery"]> | null | undefined,
): DiscoveryState {
  return {
    cached: Boolean(value?.cached),
    stale: Boolean(value?.stale),
    providerUnavailable: Boolean(value?.providerUnavailable),
    providerMessage: null,
    fetchedAt: value?.fetchedAt ?? null,
  };
}

function buildPublicRouteHref(
  candidate: ShelterCandidate,
  displayName: string,
): string {
  const params = new URLSearchParams({
    destinationLat: String(candidate.latitude),
    destinationLon: String(candidate.longitude),
    destinationName: displayName,
  });

  return `/routes?${params.toString()}`;
}

/* -------------------------------------------------------------------------- */
/* Result card                                                                */
/* -------------------------------------------------------------------------- */

function ShelterResultCard({
  candidate,
  saved,
  onToggleBookmark,
  reduceMotion,
  incidentId,
  showDistance,
  displayDistanceMeters,
  distanceUnavailableLabel,
}: {
  candidate: ShelterCandidate;
  saved: boolean;
  onToggleBookmark: () => void;
  reduceMotion: boolean;
  incidentId?: string | null;
  showDistance: boolean;
  displayDistanceMeters: number | null;
  distanceUnavailableLabel: string;
}) {
  const displayName = getCandidateName(candidate);

  const displayType = formatType(candidate.type);

  const publicRouteHref = buildPublicRouteHref(
    candidate,
    displayName,
  );

  const roadNetworkHref = incidentId
    ? `/roads?incidentId=${encodeURIComponent(incidentId)}`
    : null;

  const capacity = candidate.mappedCapacity?.trim()
    ? candidate.mappedCapacity
    : null;

  const transition = reduceMotion
    ? { duration: 0 }
    : {
        duration: 0.2,
        ease: [0.22, 1, 0.36, 1] as const,
      };

  return (
    <motion.article
      layout
      initial={reduceMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
      transition={transition}
      whileHover={reduceMotion ? undefined : { y: -2 }}
      className="group relative grid min-w-0 gap-5 overflow-hidden rounded-2xl border border-(--line) bg-(--surface) p-5 shadow-(--shadow-sm) transition-[border-color,box-shadow,background-color] duration-200 hover:border-(--line-strong) hover:bg-(--surface-raised) hover:shadow-(--shadow-md) sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto]"
    >
      <div className="absolute inset-y-5 left-0 w-0.75 rounded-r-full bg-(--line-strong) transition-colors duration-200 group-hover:bg-(--brand)" />

      <div className="min-w-0 pl-1">
        <div className="flex flex-wrap items-center gap-2.5">
          <h3 className="min-w-0 wrap-break-word text-[17px] font-semibold tracking-tight text-(--ink) sm:text-[19px]">
            {displayName}
          </h3>

          <span className="inline-flex min-h-6 items-center rounded-full border border-(--line) bg-(--surface-subtle) px-2.5 text-[10px] font-semibold tracking-wide text-(--ink-soft)">
            {displayType}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-(--text-muted)">
          <span className="inline-flex items-center gap-1.5">
            <ShieldAlert size={13} />
            Operational status unverified
          </span>

          {candidate.operator && (
            <span className="inline-flex items-center gap-1.5">
              <Building2 size={13} />
              {candidate.operator}
            </span>
          )}
        </div>

        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="min-w-0 rounded-xl border border-(--line) bg-(--surface-subtle) p-3">
            <div className="flex items-center gap-2 text-(--text-muted)">
              <Users size={14} />
              <span className="text-[11px] font-medium">
                Capacity
              </span>
            </div>

            <p className="mt-2 wrap-break-word text-[13px] font-semibold text-(--ink)">
              {capacity ?? "Not recorded"}
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-(--line) bg-(--surface-subtle) p-3">
            <div className="flex items-center gap-2 text-(--text-muted)">
              <Clock3 size={14} />
              <span className="text-[11px] font-medium">
                Opening hours
              </span>
            </div>

            <p className="mt-2 wrap-break-word text-[13px] font-semibold text-(--ink)">
              {candidate.openingHours || "Not mapped"}
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-(--line) bg-(--surface-subtle) p-3">
            <div className="flex items-center gap-2 text-(--text-muted)">
              <Navigation size={14} />
              <span className="text-[11px] font-medium">
                Access
              </span>
            </div>

            <p className="mt-2 wrap-break-word text-[13px] font-semibold text-(--ink)">
              {candidate.access || "Not mapped"}
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-(--line) bg-(--surface-subtle) p-3">
            <div className="flex items-center gap-2 text-(--text-muted)">
              <Building2 size={14} />
              <span className="text-[11px] font-medium">
                Record source
              </span>
            </div>

            <p className="mt-2 wrap-break-word text-[13px] font-semibold text-(--ink)">
              {candidate.source || "Mapped facility"}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-(--line) pt-4 text-[11px] text-(--text-muted)">
          <span>
            Map record checked {formatDate(candidate.lastSeenAt)}
          </span>

          <Link
            href={publicRouteHref}
            className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-(--ink) underline decoration-(--line-strong) underline-offset-4 transition-colors hover:decoration-(--ink) focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)"
          >
            Plan route
            <Route size={13} />
          </Link>

          {roadNetworkHref && (
            <Link
              href={roadNetworkHref}
              className="inline-flex min-h-9 items-center gap-1.5 font-semibold text-(--text-muted) underline decoration-(--line-strong) underline-offset-4 transition-colors hover:text-(--ink) focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--focus)"
            >
              Incident road network
              <Route size={13} />
            </Link>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-(--line) pt-4 lg:min-w-29.5 lg:flex-col lg:items-end lg:justify-between lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
        <div className="min-w-29.5 rounded-xl border border-(--line) bg-(--brand-soft) px-4 py-3 text-center">
          <p className="font-mono text-[20px] font-bold tracking-[-0.04em] text-(--brand-strong)">
            {showDistance && displayDistanceMeters !== null
              ? formatDistance(displayDistanceMeters)
              : "—"}
          </p>

          <p className="mt-1 text-[10px] font-medium text-(--text-muted)">
            {showDistance && displayDistanceMeters !== null
              ? "Straight-line from your device"
              : distanceUnavailableLabel}
          </p>
        </div>

        <motion.button
          type="button"
          onClick={onToggleBookmark}
          whileTap={reduceMotion ? undefined : { scale: 0.94 }}
          aria-label={
            saved
              ? `Remove ${displayName} from saved facilities`
              : `Save ${displayName}`
          }
          aria-pressed={saved}
          title={saved ? "Remove bookmark" : "Save facility"}
          className={`inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full border px-3.5 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) ${
            saved
              ? "border-(--line-strong) bg-(--brand) text-(--accent-contrast)"
              : "border-(--line-strong) bg-(--surface) text-(--ink-soft) hover:bg-(--surface-muted) hover:text-(--ink)"
          }`}
        >
          {saved ? (
            <BookmarkCheck size={17} />
          ) : (
            <Bookmark size={17} />
          )}

          <span className="text-[12px] font-semibold">
            {saved ? "Saved" : "Save"}
          </span>
        </motion.button>
      </div>
    </motion.article>
  );
}

/* -------------------------------------------------------------------------- */
/* Main component                                                             */
/* -------------------------------------------------------------------------- */

export default function PublicShelterFinder({
  incidentId = null,
}: {
  incidentId?: string | null;
}) {
  const reduceMotion = Boolean(useReducedMotion());

  // Search location and device location are independent.
  const [location, setLocation] = useState<LocationTarget | null>(null);

  const [deviceLocation, setDeviceLocation] =
    useState<LocationTarget | null>(null);

  const [gpsDistancesEnabled, setGpsDistancesEnabled] =
    useState(false);

  const [locationError, setLocationError] = useState("");
  const [isLocating, setIsLocating] = useState(false);

  const deviceDistanceIsReliable = Boolean(
    gpsDistancesEnabled &&
      deviceLocation &&
      Number.isFinite(deviceLocation.accuracyMeters) &&
      (deviceLocation.accuracyMeters ?? Infinity) <=
        MAX_DISTANCE_DISPLAY_ACCURACY_METERS,
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SearchPlace[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);

  const [activeTab, setActiveTab] =
    useState<"nearby" | "saved">("nearby");

  const [page, setPage] = useState(1);

  const [nearbyCandidates, setNearbyCandidates] =
    useState<ShelterCandidate[]>([]);
  const [mapCandidates, setMapCandidates] =
    useState<ShelterCandidate[]>([]);

  const [pagination, setPagination] =
    useState<Pagination>(EMPTY_PAGINATION);

  const [discovery, setDiscovery] =
    useState<DiscoveryState>(EMPTY_DISCOVERY);

  const [bookmarks, setBookmarks] = useState<ShelterBookmark[]>([]);
  const [bookmarksLoaded, setBookmarksLoaded] = useState(false);

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");

  const [refreshCounter, setRefreshCounter] = useState(0);

  const consumedRefreshRef = useRef(0);
  const geolocationRequestRef = useRef(0);

  const geolocationWatchRef = useRef<number | null>(null);

  const userStoppedLocationRef = useRef(false);

  const skipNextSuggestionRef = useRef(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  /* ---------------------------------------------------------------------- */
  /* Bookmark persistence                                                   */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    try {
      const stored = localStorage.getItem(BOOKMARK_STORAGE_KEY);

      if (stored) {
        const parsed: unknown = JSON.parse(stored);

        if (Array.isArray(parsed)) {
          setBookmarks(parsed as ShelterBookmark[]);
        }
      }
    } catch {
      setBookmarks([]);
    } finally {
      setBookmarksLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!bookmarksLoaded) return;

    try {
      localStorage.setItem(
        BOOKMARK_STORAGE_KEY,
        JSON.stringify(bookmarks),
      );
    } catch {
      // Bookmarks remain available for the current session.
    }
  }, [bookmarks, bookmarksLoaded]);

  const bookmarkIds = useMemo(
    () =>
      new Set(
        bookmarks.map((bookmark) => bookmark.sourceRef),
      ),
    [bookmarks],
  );

  const toggleBookmark = useCallback(
    (candidate: ShelterCandidate) => {
      setBookmarks((current) => {
        const exists = current.some(
          (bookmark) =>
            bookmark.sourceRef === candidate.sourceRef,
        );

        if (exists) {
          return current.filter(
            (bookmark) =>
              bookmark.sourceRef !== candidate.sourceRef,
          );
        }

        const bookmark: ShelterBookmark = {
          ...candidate,
          savedAt: new Date().toISOString(),
          savedAtLocation:
            location?.label ?? "Location not available",
          savedAtLocationKind: location?.kind ?? null,
          savedAtLocationAccuracyMeters:
            location?.accuracyMeters ?? null,
        };

        return [bookmark, ...current];
      });
    },
    [location],
  );

  /* ---------------------------------------------------------------------- */
  /* Geolocation                                                             */
  /* ---------------------------------------------------------------------- */

  const startLocationWatch = useCallback(
    (restart = false) => {
      if (!navigator.geolocation) {
        setLocationError(
          "This browser does not support device location.",
        );
        return;
      }

      if (geolocationWatchRef.current !== null) {
        if (!restart) return;

        navigator.geolocation.clearWatch(
          geolocationWatchRef.current,
        );

        geolocationWatchRef.current = null;
      }

      userStoppedLocationRef.current = false;

      const requestId = ++geolocationRequestRef.current;

      setGpsDistancesEnabled(false);
      setDeviceLocation(null);
      setLocationError("");
      setIsLocating(true);

      geolocationWatchRef.current =
        navigator.geolocation.watchPosition(
          (position) => {
            if (
              requestId !== geolocationRequestRef.current ||
              userStoppedLocationRef.current
            ) {
              return;
            }

            const latitude = position.coords.latitude;
            const longitude = position.coords.longitude;

            const accuracyMeters = Number.isFinite(
              position.coords.accuracy,
            )
              ? Math.max(
                  0,
                  Math.round(position.coords.accuracy),
                )
              : Infinity;

            if (
              !Number.isFinite(latitude) ||
              !Number.isFinite(longitude) ||
              latitude < -90 ||
              latitude > 90 ||
              longitude < -180 ||
              longitude > 180 ||
              !Number.isFinite(accuracyMeters)
            ) {
              setDeviceLocation(null);
              setGpsDistancesEnabled(false);
              setLocationError(
                "The browser did not return a usable device location.",
              );
              setIsLocating(false);
              return;
            }

            const currentDeviceLocation: LocationTarget = {
              latitude,
              longitude,
              label: "Current device location",
              kind: "current",
              accuracyMeters,
            };

            setDeviceLocation(currentDeviceLocation);

            // GPS is enabled even if accuracy is temporarily too low.
            // The distance display separately checks the accuracy threshold.
            setGpsDistancesEnabled(true);

            // Preserve a manually searched city as the discovery origin.
            // Personal distance still uses the device fix above.
            setLocation((currentSearchLocation) =>
              currentSearchLocation?.kind === "searched"
                ? currentSearchLocation
                : currentDeviceLocation,
            );

            setLocationError("");
            setIsLocating(false);
          },
          (error) => {
            if (requestId !== geolocationRequestRef.current) {
              return;
            }

            setDeviceLocation(null);
            setGpsDistancesEnabled(false);
            setIsLocating(false);

            if (error.code === error.PERMISSION_DENIED) {
              if (geolocationWatchRef.current !== null) {
                navigator.geolocation.clearWatch(
                  geolocationWatchRef.current,
                );

                geolocationWatchRef.current = null;
              }

              userStoppedLocationRef.current = true;

              setLocationError(
                "Location permission is disabled. Enable it in your browser settings.",
              );

              return;
            }

            setLocationError(
              error.code === error.TIMEOUT
                ? "Location detection timed out. Waiting for another fix."
                : "Device location is temporarily unavailable.",
            );
          },
          {
            enableHighAccuracy: true,
            maximumAge: 10000,
            timeout: 30000,
          },
        );
    },
    [],
  );

  const requestCurrentLocation = useCallback(() => {
    userStoppedLocationRef.current = false;

    try {
      localStorage.removeItem(GPS_PAUSED_STORAGE_KEY);
    } catch {
      // The current session can still enable location.
    }

    startLocationWatch(true);
  }, [startLocationWatch]);

  const disableDeviceDistances = useCallback(() => {
    userStoppedLocationRef.current = true;

    geolocationRequestRef.current += 1;

    if (geolocationWatchRef.current !== null) {
      navigator.geolocation.clearWatch(
        geolocationWatchRef.current,
      );

      geolocationWatchRef.current = null;
    }

    setGpsDistancesEnabled(false);
    setDeviceLocation(null);
    setLocationError("");
    setIsLocating(false);

    try {
      localStorage.setItem(
        GPS_PAUSED_STORAGE_KEY,
        "true",
      );
    } catch {
      // Pause remains effective for the current session.
    }
  }, []);

  // Read browser permission and resume a previously granted watch.
  useEffect(() => {
    let active = true;

    let permissionStatus: PermissionStatus | null = null;

    try {
      userStoppedLocationRef.current =
        localStorage.getItem(GPS_PAUSED_STORAGE_KEY) === "true";
    } catch {
      userStoppedLocationRef.current = false;
    }

    const stopWatch = () => {
      geolocationRequestRef.current += 1;

      if (geolocationWatchRef.current !== null) {
        navigator.geolocation.clearWatch(
          geolocationWatchRef.current,
        );

        geolocationWatchRef.current = null;
      }

      setDeviceLocation(null);
      setGpsDistancesEnabled(false);
      setIsLocating(false);
    };

    const handlePermissionChange = () => {
      if (!active || !permissionStatus) return;

      if (permissionStatus.state === "granted") {
        if (
          !userStoppedLocationRef.current &&
          geolocationWatchRef.current === null
        ) {
          startLocationWatch();
        }

        return;
      }

      stopWatch();

      if (permissionStatus.state === "denied") {
        setLocationError(
          "Location permission is disabled. Enable it in your browser settings.",
        );
      } else {
        setLocationError("");
      }
    };

    if (!navigator.permissions?.query) {
      // Browser lacks the permissions API. The explicit button still works.
      return () => {
        active = false;
      };
    }

    navigator.permissions
      .query({ name: "geolocation" })
      .then((status) => {
        if (!active) return;

        permissionStatus = status;

        permissionStatus.addEventListener(
          "change",
          handlePermissionChange,
        );

        handlePermissionChange();
      })
      .catch(() => {
        // Explicit location activation remains available.
      });

    return () => {
      active = false;

      permissionStatus?.removeEventListener(
        "change",
        handlePermissionChange,
      );
    };
  }, [startLocationWatch]);

  // Stop the geolocation watcher when the Shelter Finder unmounts.
  // A future visit will resume if permission remains granted and location
  // has not been explicitly paused by the operator.
  useEffect(() => {
    return () => {
      geolocationRequestRef.current += 1;

      if (geolocationWatchRef.current !== null) {
        navigator.geolocation.clearWatch(
          geolocationWatchRef.current,
        );

        geolocationWatchRef.current = null;
      }
    };
  }, []);

  /* ---------------------------------------------------------------------- */
  /* Global location search                                                  */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    if (skipNextSuggestionRef.current) {
      skipNextSuggestionRef.current = false;
      setSuggestions([]);
      setSuggestionsLoading(false);
      return;
    }

    const query = searchQuery.trim();

    if (query.length < 2) {
      setSuggestions([]);
      setSuggestionsLoading(false);
      return;
    }

    const controller = new AbortController();

    const timeout = window.setTimeout(async () => {
      setSuggestionsLoading(true);
      setSearchError("");

      try {
        const response = await fetch(
          `/api/geography/search?q=${encodeURIComponent(query)}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(
            data?.error ||
              data?.message ||
              "Location search failed.",
          );
        }

        const places = normalizeSearchPlaces(data);

        setSuggestions(places);
        setSuggestionsOpen(true);
      } catch (error) {
        if (controller.signal.aborted) return;

        setSuggestions([]);

        setSearchError(
          error instanceof Error
            ? error.message
            : "Unable to search for that location.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setSuggestionsLoading(false);
        }
      }
    }, 280);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [searchQuery]);

  const selectPlace = useCallback((place: SearchPlace) => {
    skipNextSuggestionRef.current = true;

    const shortPlaceName =
      place.displayName.split(",")[0]?.trim() ||
      place.displayName;

    setLocation({
      latitude: place.latitude,
      longitude: place.longitude,
      label: shortPlaceName,
      kind: "searched",
    });

    setSearchQuery(shortPlaceName);
    setSuggestions([]);
    setSuggestionsOpen(false);
    setSearchError("");
    setPage(1);
    setActiveTab("nearby");
  }, []);

  const submitLocationSearch = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();

      const query = searchQuery.trim();

      if (!query) {
        searchInputRef.current?.focus();
        return;
      }

      if (suggestions.length > 0) {
        selectPlace(suggestions[0]);
        return;
      }

      setSuggestionsLoading(true);
      setSearchError("");

      try {
        const response = await fetch(
          `/api/geography/search?q=${encodeURIComponent(query)}`,
          {
            cache: "no-store",
          },
        );

        const data = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(
            data?.error ||
              data?.message ||
              "Location search failed.",
          );
        }

        const places = normalizeSearchPlaces(data);

        if (!places.length) {
          setSearchError("No matching locations were found.");
          return;
        }

        selectPlace(places[0]);
      } catch (error) {
        setSearchError(
          error instanceof Error
            ? error.message
            : "Unable to search for that location.",
        );
      } finally {
        setSuggestionsLoading(false);
      }
    },
    [searchQuery, selectPlace, suggestions],
  );

  const clearLocationSearch = useCallback(() => {
    setSearchQuery("");
    setSuggestions([]);
    setSuggestionsOpen(false);
    setSearchError("");
    searchInputRef.current?.focus();
  }, []);

  /* ---------------------------------------------------------------------- */
  /* Nearby facility discovery                                               */
  /* ---------------------------------------------------------------------- */

  useEffect(() => {
    if (!location || activeTab !== "nearby") return;

    const controller = new AbortController();

    let active = true;

    const shouldForceRefresh =
      refreshCounter !== consumedRefreshRef.current;

    if (shouldForceRefresh) {
      consumedRefreshRef.current = refreshCounter;
    }

    async function loadFacilities() {
      setLoading(true);
      setLoadError("");

      try {
        const params = new URLSearchParams({
          lat: String(location!.latitude),
          lon: String(location!.longitude),
          page: String(page),
          pageSize: String(PAGE_SIZE),
        });

        if (shouldForceRefresh) {
          params.set("refresh", "1");
        }

        const response = await fetch(
          `/api/shelters/discover?${params.toString()}`,
          {
            signal: controller.signal,
            cache: "no-store",
          },
        );

        const data = (await response.json().catch(() => null)) as
          | (Partial<DiscoveryResponse> & {
              error?: string;
              message?: string;
            })
          | null;

        if (!response.ok) {
          throw new Error(
            data?.error ||
              data?.message ||
              "Unable to discover nearby facilities.",
          );
        }

        if (!active) return;

        const results = Array.isArray(data?.results)
          ? data.results
          : [];

        const responsePagination = data?.pagination;

        setNearbyCandidates(results);
        setMapCandidates(
          Array.isArray(data?.mapResults) ? data.mapResults : results,
        );

        setPagination({
          page: responsePagination?.page ?? page,
          pageSize: responsePagination?.pageSize ?? PAGE_SIZE,
          total: responsePagination?.total ?? results.length,
          totalPages: Math.max(
            1,
            responsePagination?.totalPages ?? 1,
          ),
          hasPreviousPage:
            responsePagination?.hasPreviousPage ?? page > 1,
          hasNextPage:
            responsePagination?.hasNextPage ?? false,
        });

        setDiscovery(normalizeDiscovery(data?.discovery));
      } catch (error) {
        if (!active || controller.signal.aborted) return;

        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to discover nearby facilities.",
        );
      } finally {
        if (active && !controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadFacilities();

    return () => {
      active = false;
      controller.abort();
    };
  }, [location, page, refreshCounter, activeTab]);

  /* ---------------------------------------------------------------------- */
  /* Current page data                                                       */
  /* ---------------------------------------------------------------------- */

  const savedTotalPages = Math.max(
    1,
    Math.ceil(bookmarks.length / PAGE_SIZE),
  );

  const totalPages =
    activeTab === "saved"
      ? savedTotalPages
      : Math.max(1, pagination.totalPages);

  const totalResults =
    activeTab === "saved"
      ? bookmarks.length
      : pagination.total;

  const visibleCandidates = useMemo(() => {
    const pageCandidates =
      activeTab === "saved"
        ? bookmarks.slice(
            (page - 1) * PAGE_SIZE,
            page * PAGE_SIZE,
          )
        : nearbyCandidates;

    return pageCandidates.map((candidate) => ({
      ...candidate,

      // Personal distance is always calculated from device coordinates.
      // Search-origin distances returned by the API are never displayed.
      deviceDistanceMeters:
        deviceDistanceIsReliable && deviceLocation
          ? distanceMeters(
              deviceLocation.latitude,
              deviceLocation.longitude,
              candidate.latitude,
              candidate.longitude,
            )
          : null,
    }));
  }, [
    activeTab,
    bookmarks,
    nearbyCandidates,
    page,
    deviceLocation,
    deviceDistanceIsReliable,
  ]);

  const pocketMapCenter = useMemo(() => {
    if (location) {
      return {
        latitude: location.latitude,
        longitude: location.longitude,
        label: location.label,
        kind: location.kind,
      };
    }
    if (deviceLocation) {
      return {
        latitude: deviceLocation.latitude,
        longitude: deviceLocation.longitude,
        label: deviceLocation.label,
        kind: deviceLocation.kind,
      };
    }
    return null;
  }, [location, deviceLocation]);

  const pocketMapDeviceLocation = useMemo(
    () => deviceLocation
      ? { latitude: deviceLocation.latitude, longitude: deviceLocation.longitude, accuracyMeters: deviceLocation.accuracyMeters }
      : null,
    [deviceLocation],
  );

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  const firstVisible =
    totalResults === 0
      ? 0
      : (page - 1) * PAGE_SIZE + 1;

  const lastVisible =
    activeTab === "saved"
      ? Math.min(page * PAGE_SIZE, bookmarks.length)
      : Math.min(
          (page - 1) * PAGE_SIZE + nearbyCandidates.length,
          totalResults,
        );

  const changeTab = (nextTab: "nearby" | "saved") => {
    setActiveTab(nextTab);
    setPage(1);
  };

  const refreshNearby = () => {
    if (!location || loading) return;

    setRefreshCounter((current) => current + 1);
  };

  const goToPage = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages) return;

    setPage(nextPage);
  };

  const transition = reduceMotion
    ? { duration: 0 }
    : {
        duration: 0.22,
        ease: [0.22, 1, 0.36, 1] as const,
      };

  /* ---------------------------------------------------------------------- */
  /* Render                                                                  */
  /* ---------------------------------------------------------------------- */

  return (
    <section className="mx-auto w-full min-w-0 max-w-340 space-y-8 px-1 sm:px-2">
      {/* Page heading */}

      <motion.header
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={transition}
        className="flex flex-col justify-between gap-6 md:flex-row md:items-end"
      >
        <div className="max-w-3xl">
          <div className="mb-4 inline-flex items-center gap-2.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-(--text-muted)">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-(--line) bg-(--surface) text-(--ink)">
              <MapPin size={16} />
            </span>

           
          </div>

          <h1 className="text-[clamp(2.4rem,4.5vw,4rem)] font-semibold leading-[1.04] tracking-[-0.055em] text-(--ink)">
            Find nearby shelters
            <br className="hidden sm:block" />
            {" "}and healthcare facilities.
          </h1>

          <p className="mt-4 max-w-2xl text-[14px] leading-7 text-(--text-muted) sm:text-[15px]">
            Search any city without sharing your device location.
            Personal distance estimates are calculated only from a
            browser-reported device location with sufficient accuracy.
            Mapped records are discovery leads, not confirmation of an
            operating or available shelter.
          </p>
        </div>
      </motion.header>

      {/* Location search and compact 5 km pocket map */}

      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]">
      <motion.section
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{
          ...transition,
          delay: reduceMotion ? 0 : 0.04,
        }}
        className="relative z-20 rounded-2xl border border-(--line) bg-(--surface) p-5 shadow-(--shadow-sm) sm:p-7"
      >
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold tracking-tight text-(--ink) sm:text-[20px]">
              Search a location
            </h2>

            <p className="mt-1 text-[12px] leading-5 text-(--text-muted)">
              Search cities, towns, districts or specific places worldwide.
            </p>
          </div>

          <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-(--text-muted)">
            <Navigation size={12} />
            Search radius ·{" "}
            {(PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS / 1000).toFixed(0)} km
          </span>
        </div>

        <form
          onSubmit={submitLocationSearch}
          className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap"
        >
          <div className="relative min-w-0 flex-1">
            <Search
              size={18}
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-(--text-muted)"
            />

            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(event) => {
                setSearchQuery(event.target.value);
                setSuggestionsOpen(true);
                setSearchError("");
              }}
              onFocus={() => {
                if (suggestions.length > 0) {
                  setSuggestionsOpen(true);
                }
              }}
              onBlur={() => {
                window.setTimeout(
                  () => setSuggestionsOpen(false),
                  150,
                );
              }}
              autoComplete="off"
              placeholder="Search for a city, area or place…"
              aria-label="Search for a location"
              aria-expanded={
                suggestionsOpen && suggestions.length > 0
              }
              aria-controls="shelter-location-suggestions"
              className="h-14 w-full min-w-0 rounded-xl border border-(--line-strong) bg-(--surface-subtle) pl-12 pr-11 text-[14px] text-(--ink) outline-none transition-[border-color,box-shadow,background-color] placeholder:text-(--text-muted) focus:border-(--focus) focus:bg-(--surface) focus:ring-4 focus:ring-(--brand-soft)"
            />

            {searchQuery && (
              <button
                type="button"
                onClick={clearLocationSearch}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-(--text-muted) transition-colors hover:bg-(--surface-muted) hover:text-(--ink) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--focus)"
              >
                <X size={16} />
              </button>
            )}

            <AnimatePresence>
              {suggestionsOpen && suggestions.length > 0 && (
                <motion.div
                  id="shelter-location-suggestions"
                  initial={
                    reduceMotion ? false : { opacity: 0, y: 5 }
                  }
                  animate={{ opacity: 1, y: 0 }}
                  exit={
                    reduceMotion ? undefined : { opacity: 0, y: 5 }
                  }
                  transition={transition}
                  className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 overflow-hidden rounded-xl border border-(--line-strong) bg-(--surface-raised) shadow-(--shadow-lg)"
                >
                  <div className="border-b border-(--line) px-4 py-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-(--text-muted)">
                    Matching locations
                  </div>

                  {suggestions.slice(0, 6).map((place) => (
                    <button
                      type="button"
                      key={place.id}
                      onMouseDown={(event) =>
                        event.preventDefault()
                      }
                      onClick={() => selectPlace(place)}
                      className="flex min-h-16 w-full items-start gap-3 border-b border-(--line) px-4 py-3 text-left transition-colors last:border-b-0 hover:bg-(--surface-subtle) focus-visible:bg-(--surface-subtle) focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-(--focus)"
                    >
                      <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-(--line) bg-(--surface-subtle) text-(--ink-soft)">
                        <MapPin size={16} />
                      </span>

                      <span className="min-w-0 flex-1">
                        <span className="block wrap-break-word text-[13px] font-semibold text-(--ink)">
                          {place.displayName}
                        </span>

                        <span className="mt-1 block text-[11px] text-(--text-muted)">
                          {[
                            place.city,
                            place.region,
                            place.countryName,
                          ]
                            .filter(Boolean)
                            .join(", ") || "Location result"}
                        </span>
                      </span>

                      <ChevronRight
                        size={16}
                        className="mt-2 shrink-0 text-(--text-muted)"
                      />
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>

            {suggestionsLoading && (
              <span className="absolute right-12 top-1/2 -translate-y-1/2 text-(--text-muted)">
                <LoaderCircle
                  size={16}
                  className="animate-spin"
                />
              </span>
            )}
          </div>

          <motion.button
            type="submit"
            disabled={!searchQuery.trim() || suggestionsLoading}
            whileTap={reduceMotion ? undefined : { scale: 0.98 }}
            className="inline-flex h-14 shrink-0 items-center justify-center gap-2 rounded-xl border border-(--accent) bg-(--accent) px-7 text-[13px] font-semibold text-(--accent-contrast) transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Search size={16} />
            Search location
          </motion.button>

          <motion.button
            type="button"
            onClick={requestCurrentLocation}
            disabled={isLocating}
            whileTap={reduceMotion ? undefined : { scale: 0.98 }}
            className="inline-flex h-14 shrink-0 items-center justify-center gap-2 rounded-xl border border-(--line-strong) bg-(--surface) px-4 text-[12px] font-semibold text-(--ink) transition-colors hover:bg-(--surface-muted) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) disabled:cursor-wait disabled:opacity-60"
          >
            {isLocating ? (
              <LoaderCircle
                size={15}
                className="animate-spin"
              />
            ) : (
              <LocateFixed size={15} />
            )}

            {isLocating
              ? "Locating…"
              : deviceLocation
                ? "Refresh GPS location"
                : location?.kind === "searched"
                  ? "Enable GPS distances"
                  : "Use current location"}
          </motion.button>

          {gpsDistancesEnabled && (
            <motion.button
              type="button"
              onClick={disableDeviceDistances}
              whileTap={reduceMotion ? undefined : { scale: 0.98 }}
              className="inline-flex h-14 shrink-0 items-center justify-center gap-2 rounded-xl border border-(--line-strong) bg-(--surface) px-4 text-[12px] font-semibold text-(--ink-soft) transition-colors hover:bg-(--surface-muted) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)"
            >
              Turn off distance
            </motion.button>
          )}
        </form>

        {searchError && (
          <p
            role="alert"
            className="mt-3 text-[12px] text-(--danger)"
          >
            {searchError}
          </p>
        )}

        {locationError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-xl border border-(--line) bg-(--surface-subtle) p-3.5 text-[12px] leading-5 text-(--ink-soft)"
          >
            <AlertTriangle
              size={16}
              className="mt-0.5 shrink-0 text-(--warning)"
            />
            <span>{locationError}</span>
          </div>
        )}

        {!deviceDistanceIsReliable &&
          !locationError &&
          !isLocating && (
            <p
              className="mt-3 text-xs text-(--text-muted)"
              role="status"
            >
              {deviceLocation
                ? "Location signal is too imprecise to show distances."
                : "Enable live location to see distance from this device."}
            </p>
          )}
      </motion.section>

      <aside className="min-w-0 rounded-2xl border border-(--line) bg-(--surface) p-3 shadow-(--shadow-sm) sm:p-4">
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-(--ink)">Nearby facility map</h2>
          <p className="mt-1 text-[11px] leading-5 text-(--text-muted)">A fixed 5 km discovery area. Zoom in for detail; zooming out and panning beyond the area are restricted.</p>
        </div>
        <ShelterPocketMap
          center={pocketMapCenter}
          deviceLocation={pocketMapDeviceLocation}
          facilities={
            (activeTab === "saved" ? visibleCandidates : mapCandidates).map((candidate) => ({
              sourceRef: candidate.sourceRef,
              name: getCandidateName(candidate),
              type: candidate.type,
              latitude: candidate.latitude,
              longitude: candidate.longitude,
            }))
          }
          radiusMeters={PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS}
        />
      </aside>
      </div>

      {/* Result controls */}

      <section className="min-w-0 space-y-5">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="inline-flex w-fit items-center gap-1 border-b border-(--line)">
            {(
              [
                {
                  id: "nearby",
                  label: "Nearby facilities",
                  count: pagination.total,
                },
                {
                  id: "saved",
                  label: "Saved",
                  count: bookmarks.length,
                },
              ] as const
            ).map((tab) => {
              const isActive = activeTab === tab.id;

              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => changeTab(tab.id)}
                  aria-pressed={isActive}
                  className={`relative inline-flex min-h-11 items-center justify-center gap-2 rounded-t-md px-3 text-[12px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) sm:px-4 ${
                    isActive
                      ? "text-(--ink)"
                      : "text-(--text-muted) hover:text-(--ink)"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="shelter-active-tab"
                      className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-(--accent)"
                      transition={transition}
                    />
                  )}

                  <span className="relative z-10">
                    {tab.label}
                  </span>

                  <span
                    className={`relative z-10 inline-flex min-w-6 items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                      isActive
                        ? "bg-(--surface-muted) text-(--ink)"
                        : "bg-(--surface-subtle) text-(--text-muted)"
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <motion.button
            type="button"
            onClick={refreshNearby}
            disabled={
              !location ||
              loading ||
              activeTab !== "nearby"
            }
            whileTap={reduceMotion ? undefined : { scale: 0.97 }}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-(--line-strong) bg-(--surface) px-3.5 text-[11px] font-semibold text-(--ink-soft) transition-colors hover:bg-(--surface-muted) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw
              size={15}
              className={loading ? "animate-spin" : ""}
            />
            Refresh results
          </motion.button>
        </div>

        {/* Provider/cache notice */}

        <AnimatePresence>
          {activeTab === "nearby" &&
            (discovery.stale ||
              discovery.providerUnavailable) && (
              <motion.div
                initial={
                  reduceMotion ? false : { opacity: 0, y: -5 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  reduceMotion ? undefined : { opacity: 0, y: -5 }
                }
                className="flex flex-col gap-3 rounded-xl border border-(--line-strong) bg-(--surface-subtle) p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-(--line) bg-(--surface) text-(--warning)">
                    <AlertTriangle size={17} />
                  </span>

                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-(--ink)">
                      {discovery.stale
                        ? "Showing the latest available mapped records"
                        : "Nearby map results are being refreshed"}
                    </p>

                    <p className="mt-1 text-[12px] leading-5 text-(--text-muted)">
                      {discovery.stale
                        ? "Some records may be out of date. Refresh the search before relying on them."
                        : "Try refreshing this search in a moment."}
                    </p>
                  </div>
                </div>

                {location && (
                  <button
                    type="button"
                    onClick={refreshNearby}
                    disabled={loading}
                    className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-full border border-(--line-strong) bg-(--surface) px-4 text-[11px] font-semibold text-(--ink) transition-colors hover:bg-(--surface-muted) disabled:opacity-50"
                  >
                    <RefreshCw
                      size={13}
                      className={loading ? "animate-spin" : ""}
                    />
                    Try again
                  </button>
                )}
              </motion.div>
            )}
        </AnimatePresence>

        {/* Results heading */}

        <div className="flex flex-col justify-between gap-2 border-b border-(--line) pb-4 sm:flex-row sm:items-end">
          <div>
            <h2 className="text-[21px] font-semibold tracking-[-0.035em] text-(--ink) sm:text-[24px]">
              {activeTab === "saved"
                ? "Your saved facilities"
                : location?.kind === "current"
                  ? "Facilities near your current location"
                  : "Facilities near the selected place"}
            </h2>

            <p className="mt-1 text-[12px] text-(--text-muted)">
              {activeTab === "saved"
                ? "Bookmarks stored in this browser."
                : location
                  ? "Showing mapped facilities in the selected search area."
                  : "Choose a location to begin discovering mapped facilities."}
            </p>
          </div>

          {activeTab === "nearby" &&
            location &&
            !loading && (
              <span className="text-[11px] font-medium text-(--text-muted)">
                {totalResults}{" "}
                {totalResults === 1 ? "record" : "records"} found
              </span>
            )}
        </div>

        {/* Errors */}

        {activeTab === "nearby" && loadError && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-(--line-strong) bg-(--surface-subtle) p-4"
          >
            <AlertTriangle
              size={17}
              className="mt-0.5 shrink-0 text-(--danger)"
            />

            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-semibold text-(--ink)">
                Could not load nearby facilities
              </p>

              <p className="mt-1 text-[12px] leading-5 text-(--text-muted)">
                {loadError}
              </p>
            </div>

            <button
              type="button"
              onClick={refreshNearby}
              disabled={loading}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-(--line-strong) bg-(--surface) px-3 text-[11px] font-semibold text-(--ink) hover:bg-(--surface-muted) disabled:opacity-50"
            >
              <RefreshCw size={13} />
              Retry
            </button>
          </div>
        )}

        {/* Loading */}

        {activeTab === "nearby" && loading && (
          <div
            aria-label="Loading nearby facilities"
            aria-live="polite"
            className="grid gap-3"
          >
            {Array.from({ length: 3 }).map((_, index) => (
              <motion.div
                key={index}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{
                  ...transition,
                  delay: index * 0.04,
                }}
                className="rounded-2xl border border-(--line) bg-(--surface) p-5 sm:p-6"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="h-5 w-2/5 rounded-md bg-(--surface-muted)" />
                  <div className="h-8 w-20 rounded-full bg-(--surface-muted)" />
                </div>

                <div className="mt-4 h-3 w-1/3 rounded-md bg-(--surface-muted)" />

                <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {Array.from({ length: 4 }).map((_, itemIndex) => (
                    <div
                      key={itemIndex}
                      className="h-18 rounded-xl border border-(--line) bg-(--surface-subtle)"
                    />
                  ))}
                </div>
              </motion.div>
            ))}
          </div>
        )}

        {/* No location selected */}

        {activeTab === "nearby" &&
          !location &&
          !loading && (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="grid justify-items-center rounded-2xl border border-dashed border-(--line-strong) bg-(--surface) px-6 py-14 text-center sm:py-16"
            >
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-(--line) bg-(--surface-subtle) text-(--ink)">
                <MapPin size={25} />
              </span>

              <h3 className="mt-5 text-[19px] font-semibold tracking-tight text-(--ink)">
                Start with a location
              </h3>

              <p className="mt-2 max-w-md text-[13px] leading-6 text-(--text-muted)">
                Allow device location for personal distance estimates,
                or search another city without sharing your location.
              </p>

              <button
                type="button"
                onClick={requestCurrentLocation}
                disabled={isLocating}
                className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-(--accent) px-5 text-[12px] font-semibold text-(--accent-contrast) transition-opacity hover:opacity-85 disabled:opacity-50"
              >
                {isLocating ? (
                  <LoaderCircle
                    size={15}
                    className="animate-spin"
                  />
                ) : (
                  <LocateFixed size={15} />
                )}

                {isLocating
                  ? "Finding location…"
                  : "Detect my location"}
              </button>
            </motion.div>
          )}

        {/* Empty state */}

        {!loading &&
          !loadError &&
          ((activeTab === "nearby" &&
            location &&
            nearbyCandidates.length === 0) ||
            (activeTab === "saved" &&
              bookmarks.length === 0)) && (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="grid justify-items-center rounded-2xl border border-dashed border-(--line-strong) bg-(--surface) px-6 py-14 text-center sm:py-16"
            >
              <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-(--line) bg-(--surface-subtle) text-(--ink-soft)">
                {activeTab === "saved" ? (
                  <Bookmark size={24} />
                ) : (
                  <Building2 size={24} />
                )}
              </span>

              <h3 className="mt-5 text-[19px] font-semibold tracking-tight text-(--ink)">
                {activeTab === "saved"
                  ? "No saved facilities yet"
                  : "No facilities in the current search"}
              </h3>

              <p className="mt-2 max-w-md text-[13px] leading-6 text-(--text-muted)">
                {activeTab === "saved"
                  ? "Save facilities from your nearby results to keep a local shortlist in this browser."
                  : "Try a nearby search point or refresh the 5 km search area."}
              </p>

              {activeTab === "saved" ? (
                <button
                  type="button"
                  onClick={() => changeTab("nearby")}
                  className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full bg-(--accent) px-5 text-[12px] font-semibold text-(--accent-contrast) transition-opacity hover:opacity-85"
                >
                  Browse nearby facilities
                  <ChevronRight size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={refreshNearby}
                  disabled={!location || loading}
                  className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-full border border-(--line-strong) bg-(--surface) px-5 text-[12px] font-semibold text-(--ink) transition-colors hover:bg-(--surface-muted) disabled:opacity-50"
                >
                  <RefreshCw size={15} />
                  Retry discovery
                </button>
              )}
            </motion.div>
          )}

        {/* Result list */}

        {!loading && visibleCandidates.length > 0 && (
          <AnimatePresence mode="popLayout" initial={false}>
            <div className="grid gap-3">
              {visibleCandidates.map((candidate) => (
                <ShelterResultCard
                  key={candidate.sourceRef || candidate.id}
                  candidate={candidate}
                  saved={bookmarkIds.has(candidate.sourceRef)}
                  onToggleBookmark={() =>
                    toggleBookmark(candidate)
                  }
                  reduceMotion={reduceMotion}
                  incidentId={incidentId}
                  showDistance={deviceDistanceIsReliable}
                  displayDistanceMeters={
                    candidate.deviceDistanceMeters ?? null
                  }
                  distanceUnavailableLabel={
                    isLocating
                      ? "Checking device location…"
                      : deviceLocation
                        ? "GPS accuracy too low"
                        : locationError
                          ? "Device location unavailable"
                          : "GPS off · distance hidden"
                  }
                />
              ))}
            </div>
          </AnimatePresence>
        )}

        {/* Pagination */}

        {!loading && totalResults > PAGE_SIZE && (
          <div className="flex flex-col justify-between gap-4 border-t border-(--line) pt-5 sm:flex-row sm:items-center">
            <p className="font-mono text-[11px] text-(--text-muted)">
              SHOWING {firstVisible}–{lastVisible} OF {totalResults}
            </p>

            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <button
                type="button"
                onClick={() => goToPage(page - 1)}
                disabled={
                  page <= 1 ||
                  (activeTab === "nearby" &&
                    !pagination.hasPreviousPage)
                }
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-(--line-strong) bg-(--surface) px-4 text-[12px] font-semibold text-(--ink) transition-colors hover:bg-(--surface-muted) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ChevronLeft size={15} />
                Previous
              </button>

              <span className="min-w-16 text-center font-mono text-[12px] font-semibold text-(--ink-soft)">
                {page} / {totalPages}
              </span>

              <button
                type="button"
                onClick={() => goToPage(page + 1)}
                disabled={
                  page >= totalPages ||
                  (activeTab === "nearby" &&
                    !pagination.hasNextPage)
                }
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-(--line-strong) bg-(--surface) px-4 text-[12px] font-semibold text-(--ink) transition-colors hover:bg-(--surface-muted) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus) disabled:cursor-not-allowed disabled:opacity-35"
              >
                Next
                <ChevronRight size={15} />
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Data accuracy notice */}

      
      {/* Local bookmark status */}

      <AnimatePresence>
        {bookmarksLoaded &&
          bookmarks.length > 0 &&
          activeTab === "saved" && (
            <motion.p
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex items-center justify-center gap-2 text-center text-[11px] text-(--text-muted)"
            >
              <Check size={13} />
              Saved locally in this browser. Bookmarks are not synced to an account.
            </motion.p>
          )}
      </AnimatePresence>
    </section>
  );
}
