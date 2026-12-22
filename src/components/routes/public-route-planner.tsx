
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
  type FormEvent,
} from "react";
import dynamic from "next/dynamic";
import {
  AlertTriangle,
  LocateFixed,
  LoaderCircle,
  MapPin,
  Route,
  Search,
} from "lucide-react";

type RouteMapPoint = {
  latitude: number;
  longitude: number;
  label: string;
};

type PublicRouteMapProps = {
  origin: RouteMapPoint | null;
  destination: RouteMapPoint | null;
  coordinates: [number, number][];
  loading?: boolean;
};

const EMPTY_ROUTE_COORDINATES: [number, number][] = [];

const PublicRouteMap = dynamic<PublicRouteMapProps>(
  () =>
    import("./public-route-map-client").then(
      (module) => module.default,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="grid min-h-85 place-items-center rounded-xl border border-(--line) bg-(--surface-subtle) text-sm text-(--text-muted)">
        Loading route map…
      </div>
    ),
  },
);

type Place = {
  id: string;
  displayName: string;
  latitude: number;
  longitude: number;
};

type RouteResult = {
  distanceMeters: number;
  durationSeconds: number;
  geometry: [number, number][];
  provider: string;
  disclaimer: string;
};

function formatDistance(meters: number) {
  return meters < 1000
    ? `${Math.round(meters)} m`
    : `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));

  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;

  return remainder
    ? `${hours} hr ${remainder} min`
    : `${hours} hr`;
}

function PlaceField({
  label,
  value,
  selected,
  onChange,
  onSelect,
}: {
  label: string;
  value: string;
  selected: Place | null;
  onChange: (value: string) => void;
  onSelect: (place: Place) => void;
}) {
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (selected || value.trim().length < 3) {
      setSuggestions([]);
      setBusy(false);
      return;
    }

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setBusy(true);
      setError("");

      try {
        const response = await fetch(
          `/api/geography/search?q=${encodeURIComponent(value.trim())}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "Location search failed.");
        }

        setSuggestions((data.results ?? []).slice(0, 6));
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(
            cause instanceof Error
              ? cause.message
              : "Location search failed.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setBusy(false);
        }
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value, selected]);

  return (
    <div className="relative min-w-0">
      <label className="mb-2 block text-xs font-semibold text-(--ink-soft)">
        {label}
      </label>

      <div className="relative">
        <MapPin
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"
        />

        <input
          value={selected?.displayName ?? value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={`Search ${label.toLowerCase()}…`}
          className="h-12 w-full min-w-0 rounded-lg border border-(--line) bg-(--surface) pl-9 pr-10 text-sm text-(--ink) outline-none focus:border-(--line-strong) focus:ring-2 focus:ring-(--focus)/15"
          aria-label={label}
        />

        {busy && (
          <LoaderCircle
            size={15}
            className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-(--text-muted)"
          />
        )}
      </div>

      {error && (
        <p role="alert" className="mt-1 text-xs text-(--danger)">
          {error}
        </p>
      )}

      {suggestions.length > 0 && !selected && (
        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-(--line) bg-(--surface-raised) p-1 shadow-xl">
          {suggestions.map((place) => (
            <button
              type="button"
              key={place.id}
              onClick={() => {
                onSelect(place);
                setSuggestions([]);
              }}
              className="block min-h-11 w-full rounded-md px-3 py-2 text-left text-xs text-(--ink) hover:bg-(--surface-muted)"
            >
              <span className="block font-semibold">
                {place.displayName.split(",")[0]}
              </span>

              <span className="mt-0.5 block line-clamp-2 text-(--text-muted)">
                {place.displayName}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function PublicRoutePlanner({
  initialDestination,
}: {
  initialDestination: {
    latitude: number;
    longitude: number;
    name: string;
  } | null;
}) {
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(
    initialDestination
      ? {
          id: "selected-facility",
          displayName: initialDestination.name,
          latitude: initialDestination.latitude,
          longitude: initialDestination.longitude,
        }
      : null,
  );
  const [originQuery, setOriginQuery] = useState("");
  const [destinationQuery, setDestinationQuery] = useState(
    initialDestination?.name ?? "",
  );
  const [locating, setLocating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [route, setRoute] = useState<RouteResult | null>(null);

  const originWasManuallyEditedRef = useRef(false);
  const autoRouteKeyRef = useRef<string | null>(null);

  const calculateRouteFor = useCallback(
    async (from: Place, to: Place) => {
      setLoading(true);
      setError("");
      setRoute(null);

      try {
        const response = await fetch("/api/routes/directions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin: {
              latitude: from.latitude,
              longitude: from.longitude,
            },
            destination: {
              latitude: to.latitude,
              longitude: to.longitude,
            },
          }),
        });

        const data = await response.json();
        if (!response.ok) {
          throw new Error(data.error || "Unable to calculate route.");
        }
        setRoute(data as RouteResult);
      } catch (cause) {
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to calculate route.",
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const useCurrentLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setError("This browser does not support location detection.");
      return;
    }

    setLocating(true);
    setError("");

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const currentOrigin: Place = {
          id: "device-location",
          displayName: "Current device location",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        originWasManuallyEditedRef.current = false;
        setOrigin(currentOrigin);
        setOriginQuery("");
        setLocating(false);
        if (destination) void calculateRouteFor(currentOrigin, destination);
      },
      (cause) => {
        setError(
          cause.code === cause.PERMISSION_DENIED
            ? "Location permission was denied. Search for an origin to calculate the route."
            : "Your current location could not be detected. Search for an origin instead.",
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 },
    );
  }, [calculateRouteFor, destination]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!origin || !destination) {
      setError("Choose both an origin and a destination before calculating the route.");
      return;
    }
    await calculateRouteFor(origin, destination);
  }

  // Shelter Finder handoff: a selected destination is enough to start the
  // workflow. Request GPS, then calculate automatically when a fix arrives.
  // A manual origin edit made while GPS is pending always takes precedence.
  useEffect(() => {
    if (!initialDestination) return;

    const nextDestination: Place = {
      id: "selected-facility",
      displayName: initialDestination.name,
      latitude: initialDestination.latitude,
      longitude: initialDestination.longitude,
    };

    setDestination(nextDestination);
    setDestinationQuery(nextDestination.displayName);
    setRoute(null);

    const handoffKey = `${nextDestination.latitude.toFixed(6)},${nextDestination.longitude.toFixed(6)}`;
    if (autoRouteKeyRef.current === handoffKey) return;
    autoRouteKeyRef.current = handoffKey;

    if (!navigator.geolocation) {
      setError("Destination loaded. This browser cannot detect your location, so choose a starting point manually.");
      return;
    }

    setLocating(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        if (originWasManuallyEditedRef.current) return;

        const currentOrigin: Place = {
          id: "device-location",
          displayName: "Current device location",
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        setOrigin(currentOrigin);
        setOriginQuery("");
        void calculateRouteFor(currentOrigin, nextDestination);
      },
      (cause) => {
        setLocating(false);
        if (originWasManuallyEditedRef.current) return;
        setError(
          cause.code === cause.PERMISSION_DENIED
            ? "Destination loaded, but location permission was denied. Select a starting point to continue."
            : "Destination loaded, but your current location could not be detected. Select a starting point to continue.",
        );
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 },
    );
  }, [initialDestination, calculateRouteFor]);

  const originMapPoint = useMemo<RouteMapPoint | null>(
    () => origin
      ? { latitude: origin.latitude, longitude: origin.longitude, label: origin.displayName }
      : null,
    [origin],
  );

  const destinationMapPoint = useMemo<RouteMapPoint | null>(
    () => destination
      ? { latitude: destination.latitude, longitude: destination.longitude, label: destination.displayName }
      : null,
    [destination],
  );

  return (
    <section className="mx-auto w-full max-w-295 min-w-0 space-y-6">
      <header className="space-y-2 border-b border-(--line) pb-5">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.12em] text-(--text-muted)">
          <Route size={15} /> 
        </p>
        <h1 className="text-2xl font-semibold tracking-tight text-(--ink) sm:text-3xl">
          Plan a route to a facility
        </h1>
        <p className="max-w-2xl text-sm leading-6 text-(--text-muted)">
          Check a general road route to any selected shelter, hospital, clinic
          or destination. This planner works without creating an incident.
        </p>
      </header>

      <form
        onSubmit={submit}
        className="grid min-w-0 gap-4 rounded-xl border border-(--line) bg-(--surface) p-4 shadow-(--shadow-sm) sm:p-5"
      >
        <div className="grid min-w-0 gap-4 md:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <PlaceField
              label="Starting point"
              value={originQuery}
              selected={origin}
              onChange={(value) => {
                originWasManuallyEditedRef.current = true;
                setOriginQuery(value);
                setOrigin(null);
                setRoute(null);
              }}
              onSelect={(place) => {
                originWasManuallyEditedRef.current = true;
                setOrigin(place);
                setOriginQuery(place.displayName);
                setRoute(null);
              }}
            />
            <button
              type="button"
              onClick={useCurrentLocation}
              disabled={locating}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-(--line) px-3 text-xs font-semibold text-(--ink) hover:bg-(--surface-muted) disabled:opacity-50"
            >
              {locating ? <LoaderCircle size={14} className="animate-spin" /> : <LocateFixed size={14} />}
              {locating ? "Finding location…" : "Use current location"}
            </button>
          </div>

          <PlaceField
            label="Destination facility or place"
            value={destinationQuery}
            selected={destination}
            onChange={(value) => {
              setDestinationQuery(value);
              setDestination(null);
              setRoute(null);
            }}
            onSelect={(place) => {
              setDestination(place);
              setDestinationQuery(place.displayName);
              setRoute(null);
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-(--line) pt-4">
          <p className="max-w-xl text-xs leading-5 text-(--text-muted)">
            Selecting a facility from Shelter Finder pre-fills the destination
            and automatically requests your current location. Manual controls
            remain available.
          </p>
          <button
            type="submit"
            disabled={loading || !origin || !destination}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-(--accent) px-5 text-xs font-semibold text-(--accent-contrast) disabled:cursor-not-allowed disabled:opacity-45"
          >
            {loading ? <LoaderCircle size={15} className="animate-spin" /> : <Search size={15} />}
            {loading ? "Calculating route…" : "Calculate road route"}
          </button>
        </div>
      </form>

      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-(--danger)/30 bg-(--danger)/10 p-3 text-sm text-(--danger)">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" /> {error}
        </div>
      )}

      {route && origin && destination && (
        <section className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-(--line) bg-(--surface) p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-semibold text-(--ink)">Suggested road route</h2>
            <p className="mt-1 text-xs text-(--text-muted)">{origin.displayName} → {destination.displayName}</p>
          </div>
          <div className="flex gap-5">
            <div>
              <p className="font-mono text-xl font-bold text-(--ink)">{formatDistance(route.distanceMeters)}</p>
              <p className="text-[10px] text-(--text-muted)">Road distance</p>
            </div>
            <div>
              <p className="font-mono text-xl font-bold text-(--ink)">{formatDuration(route.durationSeconds)}</p>
              <p className="text-[10px] text-(--text-muted)">Estimated drive</p>
            </div>
          </div>
          <p className="w-full text-xs leading-5 text-(--text-muted)">
            {route.disclaimer} Estimated travel time is a routing-service estimate,
            not live traffic or a verified emergency dispatch instruction.
          </p>
        </section>
      )}

      <section className="space-y-3 rounded-xl border border-(--line) bg-(--surface) p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-(--ink)">Route map</h2>
          <p className="text-[11px] text-(--text-muted)">
            {loading
              ? "Keeping your locations visible while the road route loads."
              : route
                ? `Route data: ${route.provider}`
                : "The map stays ready while you choose locations."}
          </p>
        </div>
        <PublicRouteMap
          origin={originMapPoint}
          destination={destinationMapPoint}
          coordinates={route?.geometry ?? EMPTY_ROUTE_COORDINATES}
          loading={loading || locating}
        />
        <div className="flex items-start gap-2 rounded-lg border border-(--warning)/30 bg-(--warning)/10 p-3 text-xs leading-5 text-(--text-muted)">
          <AlertTriangle size={15} className="mt-0.5 shrink-0 text-(--warning)" />
          <span>
            General road preview only. This route does not account for live
            traffic or incident-specific road closures.
          </span>
        </div>
      </section>
    </section>
  );
}
