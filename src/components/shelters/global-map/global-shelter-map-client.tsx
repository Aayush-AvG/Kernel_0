"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";
import {
  LocateFixed,
  LoaderCircle,
  RefreshCw,
  Send,
} from "lucide-react";

type CommunityUpdate = null | {
  suggestedCapacity: number | null;
  suggestedOpeningHours: string | null;
  suggestedPhone: string | null;
  suggestedStatus: string | null;
  notes: string;
  reviewedAt: string | null;
};

type FacilityItem = {
  kind: "facility";
  sourceRef: string;
  name: string;
  facilityType: string;
  latitude: number;
  longitude: number;
  operator: string | null;
  mappedCapacity: string | null;
  openingHours: string | null;
  access: string | null;
  communityUpdate: CommunityUpdate;
  availability: string;
  tile: string;
};

type ClusterItem = {
  kind: "cluster";
  id: string;
  latitude: number;
  longitude: number;
  count: number;
  healthcare: number;
  potentialShelters: number;
  tile: string;
};

type TileItem = FacilityItem | ClusterItem;

type MapResponse = {
  zoom: number;
  mode: "clusters" | "facilities";
  items: TileItem[];
  count: number;
  truncated: boolean;
  fetchedAt: string;
  source: string;
};

type Viewport = {
  south: number;
  west: number;
  north: number;
  east: number;
  zoom: number;
};

type DevicePoint = {
  latitude: number;
  longitude: number;
  accuracy: number;
};

const DEFAULT_CENTER: [number, number] = [20, 0];
const INITIAL_RADIUS_METERS = 15_000;
const MAX_TILES_PER_VIEW = 24;
const TILE_PREFETCH_MARGIN = 1;
const MAX_MERCATOR_LATITUDE = 85.05112878;

const facilityIcon = L.divIcon({
  className: "",
  html: '<div style="width:17px;height:17px;border:2px solid white;border-radius:50%;background:#16856d;box-shadow:0 1px 7px #0008"></div>',
  iconSize: [17, 17],
  iconAnchor: [8.5, 8.5],
});
const hospitalIcon = L.divIcon({
  className: "",
  html: '<div style="width:18px;height:18px;border:2px solid white;border-radius:5px;background:#b43f3f;box-shadow:0 1px 7px #0008"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});
const potentialIcon = L.divIcon({
  className: "",
  html: '<div style="width:17px;height:17px;border:2px solid white;border-radius:4px;background:#c58b2b;box-shadow:0 1px 7px #0008"></div>',
  iconSize: [17, 17],
  iconAnchor: [8.5, 8.5],
});
const deviceIcon = L.divIcon({
  className: "",
  html: '<div style="width:19px;height:19px;border:3px solid white;border-radius:50%;background:#2563eb;box-shadow:0 0 0 5px #2563eb33,0 1px 8px #0008"></div>',
  iconSize: [19, 19],
  iconAnchor: [9.5, 9.5],
});

function tileXForLongitude(longitude: number, zoom: number) {
  const count = 2 ** zoom;
  return Math.floor(((longitude + 180) / 360) * count);
}

function tileYForLatitude(latitude: number, zoom: number) {
  const count = 2 ** zoom;
  const bounded = Math.max(-MAX_MERCATOR_LATITUDE, Math.min(MAX_MERCATOR_LATITUDE, latitude));
  const radians = (bounded * Math.PI) / 180;
  return Math.floor(
    ((1 - Math.asinh(Math.tan(radians)) / Math.PI) / 2) * count,
  );
}

function modulo(value: number, divisor: number) {
  return ((value % divisor) + divisor) % divisor;
}

function getTileKeys(viewport: Viewport): string[] {
  const zoom = Math.max(2, Math.min(18, Math.floor(viewport.zoom)));
  const count = 2 ** zoom;
  const minX = tileXForLongitude(viewport.west, zoom);
  const maxX = tileXForLongitude(viewport.east, zoom);
  const minY = Math.max(0, tileYForLatitude(viewport.north, zoom));
  const maxY = Math.min(count - 1, tileYForLatitude(viewport.south, zoom));
  const pad = zoom >= 9 ? TILE_PREFETCH_MARGIN : 0;
  const keys = new Set<string>();

  const xSpan = Math.min(count, Math.max(1, maxX - minX + 1 + pad * 2));
  const yStart = Math.max(0, minY - pad);
  const yEnd = Math.min(count - 1, maxY + pad);

  for (let xOffset = 0; xOffset < xSpan; xOffset += 1) {
    const x = modulo(minX - pad + xOffset, count);
    for (let y = yStart; y <= yEnd; y += 1) {
      keys.add(`${zoom}/${x}/${y}`);
    }
  }

  const result = [...keys];
  if (result.length > MAX_TILES_PER_VIEW) {
    const visible = new Set<string>();
    for (let x = minX; x <= maxX && visible.size < MAX_TILES_PER_VIEW; x += 1) {
      for (let y = minY; y <= maxY && visible.size < MAX_TILES_PER_VIEW; y += 1) {
        visible.add(`${zoom}/${modulo(x, count)}/${Math.max(0, Math.min(count - 1, y))}`);
      }
    }
    return [...visible];
  }

  return result;
}


function MapViewportController({
  liveLocation,
  followDevice,
  onChange,
  onUserMove,
}: {
  liveLocation: DevicePoint | null;
  followDevice: boolean;
  onChange: (viewport: Viewport) => void;
  onUserMove: () => void;
}) {
  const map = useMap();
  const hasInitialisedFromGps = useRef(false);
  const wasFollowing = useRef(followDevice);

  const publish = useCallback(() => {
    const bounds = map.getBounds();
    onChange({
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
      zoom: map.getZoom(),
    });
  }, [map, onChange]);

  useMapEvents({
    moveend: publish,
    zoomend: publish,
    dragstart: onUserMove,
  });

 useEffect(() => {
  if (!liveLocation) return;

  const shouldFitInitialRadius = !hasInitialisedFromGps.current;
  const followWasJustEnabled = followDevice && !wasFollowing.current;

  wasFollowing.current = followDevice;

  if (shouldFitInitialRadius || followWasJustEnabled) {
    const latitude = liveLocation.latitude;
    const longitude = liveLocation.longitude;

    // Calculate a geographic bounding box for the 15 km radius.
    // This does not require creating or attaching a Leaflet circle.
    const earthRadiusMeters = 6_371_008.8;
    const angularRadius = INITIAL_RADIUS_METERS / earthRadiusMeters;

    const latitudeDelta = (angularRadius * 180) / Math.PI;

    const latitudeRadians = (latitude * Math.PI) / 180;
    const longitudeDelta =
      (angularRadius /
        Math.max(Math.abs(Math.cos(latitudeRadians)), 0.01)) *
      (180 / Math.PI);

    const south = Math.max(
      -MAX_MERCATOR_LATITUDE,
      latitude - latitudeDelta,
    );

    const north = Math.min(
      MAX_MERCATOR_LATITUDE,
      latitude + latitudeDelta,
    );

    const crossesAntimeridian =
      longitude - longitudeDelta < -180 ||
      longitude + longitudeDelta > 180;

    const west = crossesAntimeridian
      ? -180
      : Math.max(-180, longitude - longitudeDelta);

    const east = crossesAntimeridian
      ? 180
      : Math.min(180, longitude + longitudeDelta);

    const radiusBounds = L.latLngBounds(
      [south, west],
      [north, east],
    );

    map.fitBounds(radiusBounds, {
      padding: [22, 22],
      maxZoom: 12,
      animate: false,
    });

    hasInitialisedFromGps.current = true;
    return;
  }

  if (followDevice) {
    map.panTo(
      [liveLocation.latitude, liveLocation.longitude],
      { animate: false },
    );
  }
}, [map, liveLocation, followDevice]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(publish);
    return () => window.cancelAnimationFrame(frame);
  }, [publish]);

  return null;
}

function ClusterMarker({ cluster }: { cluster: ClusterItem }) {
  const map = useMap();
  const icon = useMemo(
    () => L.divIcon({
      className: "",
      html: `<div style="display:flex;align-items:center;justify-content:center;width:42px;height:42px;border:3px solid white;border-radius:50%;background:conic-gradient(#b43f3f 0 ${cluster.count ? Math.round((cluster.healthcare / cluster.count) * 100) : 50}%,#16856d ${cluster.count ? Math.round((cluster.healthcare / cluster.count) * 100) : 50}% 100%);color:white;font:700 12px/1 system-ui;text-shadow:0 1px 2px #000;box-shadow:0 2px 10px #0007">${cluster.count > 9999 ? "9.9k+" : cluster.count}</div>`,
      iconSize: [42, 42],
      iconAnchor: [21, 21],
    }),
    [cluster.count, cluster.healthcare],
  );

  return (
    <Marker
      position={[cluster.latitude, cluster.longitude]}
      icon={icon}
      eventHandlers={{
        click: () => map.flyTo(
          [cluster.latitude, cluster.longitude],
          Math.min(18, map.getZoom() + 2),
          { duration: 0.45 },
        ),
      }}
    >
      <Popup>
        <strong>{cluster.count.toLocaleString()} mapped candidates</strong>
        <div className="mt-1 text-xs">Healthcare: {cluster.healthcare.toLocaleString()}</div>
        <div className="text-xs">Potential shelters / assembly sites: {cluster.potentialShelters.toLocaleString()}</div>
        <div className="mt-2 text-[10px] text-zinc-500">Select the cluster to zoom in.</div>
      </Popup>
    </Marker>
  );
}

function SuggestionForm({
  facility,
  onSubmitted,
}: {
  facility: FacilityItem;
  onSubmitted: () => void;
}) {
  const [capacity, setCapacity] = useState(
    facility.communityUpdate?.suggestedCapacity?.toString() ?? "",
  );
  const [hours, setHours] = useState(
    facility.communityUpdate?.suggestedOpeningHours ?? facility.openingHours ?? "",
  );
  const [phone, setPhone] = useState(facility.communityUpdate?.suggestedPhone ?? "");
  const [status, setStatus] = useState(facility.communityUpdate?.suggestedStatus ?? "UNKNOWN");
  const [notes, setNotes] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/global-shelters/updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceRef: facility.sourceRef,
          facilityName: facility.name,
          suggestedCapacity: capacity.trim() ? Number(capacity) : null,
          suggestedOpeningHours: hours || null,
          suggestedPhone: phone || null,
          suggestedStatus: status,
          notes,
          contributorName: name || null,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to submit update.");
      setMessage("Submitted for review. The public record changes only after approval.");
      setNotes("");
      onSubmitted();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to submit update.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 w-[min(310px,78vw)] space-y-2 border-t border-(--line) pt-3">
      <p className="text-[11px] font-semibold text-(--ink)">Suggest a facility update</p>
      <div className="grid grid-cols-2 gap-2">
        <input aria-label="Suggested capacity" type="number" min="0" max="100000" value={capacity} onChange={(event) => setCapacity(event.target.value)} placeholder="Capacity" className="h-9 min-w-0 rounded-md border border-(--line) bg-(--surface) px-2 text-xs" />
        <select aria-label="Current status" value={status} onChange={(event) => setStatus(event.target.value)} className="h-9 min-w-0 rounded-md border border-(--line) bg-(--surface) px-2 text-xs">
          <option value="UNKNOWN">Unknown</option><option value="OPEN">Reported open</option><option value="FULL">Reported full</option><option value="CLOSED">Reported closed</option>
        </select>
      </div>
      <input value={hours} onChange={(event) => setHours(event.target.value)} placeholder="Opening hours (optional)" className="h-9 w-full rounded-md border border-(--line) bg-(--surface) px-2 text-xs" />
      <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="Contact phone (optional)" className="h-9 w-full rounded-md border border-(--line) bg-(--surface) px-2 text-xs" />
      <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name (optional)" className="h-9 w-full rounded-md border border-(--line) bg-(--surface) px-2 text-xs" />
      <textarea required minLength={10} maxLength={1200} rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="What did you verify, and when? Please explain the source of this information." className="w-full resize-y rounded-md border border-(--line) bg-(--surface) p-2 text-xs" />
      {error && <p className="text-[11px] text-(--danger)">{error}</p>}
      {message && <p className="text-[11px] text-(--success)">{message}</p>}
      <button type="submit" disabled={busy} className="inline-flex min-h-9 items-center gap-2 rounded-md bg-(--accent) px-3 text-xs font-semibold text-(--accent-contrast) disabled:opacity-50">
        {busy ? <LoaderCircle size={13} className="animate-spin" /> : <Send size={13} />}Submit for review
      </button>
    </form>
  );
}

export default function GlobalShelterMapClient() {
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [items, setItems] = useState<TileItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [lastFetched, setLastFetched] = useState("");
  const [deviceLocation, setDeviceLocation] = useState<DevicePoint | null>(null);
  const [locationError, setLocationError] = useState("");
  const [followDevice, setFollowDevice] = useState(true);

  const onViewport = useCallback((value: Viewport) => setViewport(value), []);
  const onUserMove = useCallback(() => setFollowDevice(false), []);

  useEffect(() => {
    if (!navigator.geolocation) {
      setLocationError("This browser does not support device location. You can still pan the map manually.");
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setDeviceLocation({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
        });
        setLocationError("");
      },
      (cause) => {
        setLocationError(
          cause.code === cause.PERMISSION_DENIED
            ? "Location permission is off. Enable it in your browser or pan the map manually."
            : "Current location is unavailable. Pan the map to explore facilities.",
        );
      },
      { enableHighAccuracy: true, maximumAge: 15_000, timeout: 20_000 },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    if (!viewport) return;
    if (deviceLocation && followDevice && viewport.zoom < 6) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");

      try {
        if (viewport.zoom >= 6) {
          const params = new URLSearchParams({
            south: String(Math.max(-85, viewport.south)),
            west: String(Math.max(-180, viewport.west)),
            north: String(Math.min(85, viewport.north)),
            east: String(Math.min(180, viewport.east)),
          });
          const response = await fetch(`/api/global-shelters?${params.toString()}`, {
            cache: "no-store",
            signal: controller.signal,
          });
          const data = await response.json() as {
            facilities?: Array<{
              sourceRef: string;
              name: string;
              facilityType: string;
              latitude: number;
              longitude: number;
              operator: string | null;
              mappedCapacity: string | null;
              openingHours: string | null;
              access: string | null;
              communityUpdate?: CommunityUpdate;
              availability?: string;
            }>;
            fetchedAt?: string;
          } & { error?: string };

          if (!response.ok) {
            if (response.status === 413) {
              throw new Error("Zoom in further to load facilities for this area.");
            }
            throw new Error("Map data could not be loaded. Refresh the map to try again.");
          }

          const mappedItems: FacilityItem[] = (data.facilities ?? []).map((facility) => ({
            kind: "facility",
            sourceRef: facility.sourceRef,
            name: facility.name,
            facilityType: facility.facilityType,
            latitude: facility.latitude,
            longitude: facility.longitude,
            operator: facility.operator,
            mappedCapacity: facility.mappedCapacity,
            openingHours: facility.openingHours,
            access: facility.access,
            communityUpdate: facility.communityUpdate ?? null,
            availability: facility.availability ?? "UNVERIFIED",
            tile: "live",
          }));
          setItems(mappedItems);
          setLastFetched(data.fetchedAt || new Date().toISOString());
          setNotice("");
          return;
        }

        // At country/world zoom levels, use precomputed clusters. Once the
        // operator zooms into a region, live viewport discovery takes over.
        const requestedTiles = getTileKeys(viewport);
        const response = await fetch("/api/global-shelters/tiles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tiles: requestedTiles }),
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json() as MapResponse & { error?: string };
        if (!response.ok) {
          throw new Error("Map data could not be loaded. Zoom in or refresh the map.");
        }
        setItems(Array.isArray(data.items) ? data.items : []);
        setLastFetched(data.fetchedAt || new Date().toISOString());
        setNotice("");
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : "Map data could not be loaded.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 180);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [viewport, refreshKey, deviceLocation, followDevice]);

  const counts = useMemo(() => {
    let facilities = 0;
    let hospitals = 0;
    let potentialShelters = 0;
    let clusters = 0;

    for (const item of items) {
      if (item.kind === "cluster") {
        clusters += 1;
        facilities += item.count;
        hospitals += item.healthcare;
        potentialShelters += item.potentialShelters;
      } else {
        facilities += 1;
        if (/hospital|clinic|health|doctor|medical|dental/i.test(item.facilityType)) hospitals += 1;
        else potentialShelters += 1;
      }
    }

    return { facilities, hospitals, potentialShelters, clusters };
  }, [items]);

  const centerOnDevice = useCallback(() => {
    if (!deviceLocation) {
      if (!navigator.geolocation) {
        setLocationError("This browser does not support device location.");
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setDeviceLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
          });
          setFollowDevice(true);
        },
        () => {
          setLocationError("Could not access your current location. Check browser location permission.");
        },
        { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 },
      );
      return;
    }
    setFollowDevice(true);
  }, [deviceLocation]);

  function refreshMap() {
    setRefreshKey((value) => value + 1);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-(--ink)">Global mapped shelters and healthcare facilities</p>
          <p className="mt-1 text-xs text-(--text-muted)">Explore mapped facilities worldwide. Zoom into an area to load its live facility records.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/shelters/updates" className="inline-flex min-h-10 items-center rounded-lg border border-(--line) px-3 text-xs font-semibold text-(--ink)">Review community updates</a>
          <button type="button" onClick={centerOnDevice} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-(--line) px-3 text-xs font-semibold text-(--ink)"><LocateFixed size={14} />Center on me</button>
          <button type="button" onClick={refreshMap} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-(--line) px-3 text-xs font-semibold disabled:opacity-40"><RefreshCw size={14} />Refresh map</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-2 text-[11px] text-(--text-muted)">
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#b43f3f]" />Hospitals & healthcare</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#16856d]" />Shelters & assembly points</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#c58b2b]" />Potential shelter sites</span>
        <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-[#2563eb]" />Your live location</span>
      </div>

      <div className="overflow-hidden rounded-xl border border-(--line)">
        <MapContainer
          center={DEFAULT_CENTER}
          zoom={2}
          minZoom={2}
          maxZoom={18}
          scrollWheelZoom
          worldCopyJump
          style={{ height: "min(72vh, 720px)", minHeight: 420, width: "100%", background: "#e7e8e3" }}
        >
         <TileLayer
  url={
    process.env.NEXT_PUBLIC_MAP_TILE_URL ??
    "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
  }
  maxZoom={19}
  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
/>
          <MapViewportController
            liveLocation={deviceLocation}
            followDevice={followDevice}
            onChange={onViewport}
            onUserMove={onUserMove}
          />
          {deviceLocation && (
            <Marker position={[deviceLocation.latitude, deviceLocation.longitude]} icon={deviceIcon} zIndexOffset={1000}>
              <Popup>
                <strong>Your current location</strong><br />
                GPS accuracy: ±{Math.round(deviceLocation.accuracy)} m
              </Popup>
            </Marker>
          )}
          {items.map((item) => {
            if (item.kind === "cluster") {
              return <ClusterMarker key={`cluster:${item.tile}:${item.id}`} cluster={item} />;
            }

            const icon = /hospital|clinic|health|doctor|medical|dental/i.test(item.facilityType)
              ? hospitalIcon
              : /school|community/i.test(item.facilityType)
                ? potentialIcon
                : facilityIcon;

            return (
              <Marker
                key={`facility:${item.sourceRef}`}
                position={[item.latitude, item.longitude]}
                icon={icon}
              >
                <Popup maxWidth={340} minWidth={280}>
                  <div className="min-w-0 text-[12px]">
                    <strong className="block text-sm">{item.name}</strong>
                    <span className="text-[11px] text-zinc-500">
                      {item.facilityType} · {item.availability === "UNVERIFIED" ? "Unverified" : `Community reported ${item.availability.toLowerCase()}`}
                    </span>
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                      <span>Capacity: {item.communityUpdate?.suggestedCapacity ?? item.mappedCapacity ?? "Not recorded"}</span>
                      <span>Hours: {item.communityUpdate?.suggestedOpeningHours ?? item.openingHours ?? "Not mapped"}</span>
                      <span className="col-span-2">Contact: {item.communityUpdate?.suggestedPhone ?? "Not recorded"}</span>
                    </div>
                    {item.communityUpdate && (
                      <p className="mt-2 rounded bg-emerald-50 p-2 text-[10px] text-emerald-800">Reviewed community update: {item.communityUpdate.notes}</p>
                    )}
                    <SuggestionForm facility={item} onSubmitted={() => setNotice("Community update submitted and awaiting review.")} />
                  </div>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-(--text-muted)">
        <span>
          {loading
            ? "Updating map…"
            : counts.facilities > 0
              ? `${counts.facilities.toLocaleString()} mapped facilities in this view`
              : ""}
        </span>
        <span>{lastFetched ? `Updated ${new Date(lastFetched).toLocaleTimeString()}` : ""}</span>
      </div>

     
    </section>
  );
}
