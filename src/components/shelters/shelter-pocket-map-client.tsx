"use client";

import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { distanceMeters } from "@/lib/geography/distance";

type MapPoint = {
  latitude: number;
  longitude: number;
  label: string;
  kind: "current" | "searched";
};

type MapFacility = {
  sourceRef: string;
  name: string;
  type: string;
  latitude: number;
  longitude: number;
};

export type ShelterPocketMapProps = {
  center: MapPoint | null;
  deviceLocation: {
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
  } | null;
  facilities: MapFacility[];
  radiusMeters: number;
};

const userIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:19px;height:19px;border:3px solid #fff;border-radius:50%;background:#2563eb;box-shadow:0 0 0 5px #2563eb33,0 1px 8px #0008"></span>',
  iconSize: [19, 19],
  iconAnchor: [9.5, 9.5],
});

const shelterIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:17px;height:17px;border:3px solid #fff;border-radius:50%;background:#16845b;box-shadow:0 1px 8px #0008"></span>',
  iconSize: [17, 17],
  iconAnchor: [8.5, 8.5],
});

const healthcareIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:18px;height:18px;border:3px solid #fff;border-radius:5px;background:#b4534b;box-shadow:0 1px 8px #0008"></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return entities[character] ?? character;
  });
}

export default function ShelterPocketMapClient({
  center,
  deviceLocation,
  facilities,
  radiusMeters,
}: ShelterPocketMapProps) {
  const mapElementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layersRef = useRef<L.LayerGroup | null>(null);
  const lastCenterRef = useRef<{ latitude: number; longitude: number; kind: "current" | "searched" } | null>(null);

  const deviceDistance = useMemo(() => {
    if (!center || !deviceLocation) return null;
    return distanceMeters(
      center.latitude,
      center.longitude,
      deviceLocation.latitude,
      deviceLocation.longitude,
    );
  }, [center, deviceLocation]);

  useEffect(() => {
    const container = mapElementRef.current;
    if (!center || !container || mapRef.current) return;

    const map = L.map(container, {
      center: [center.latitude, center.longitude],
      zoom: 12,
      minZoom: 12,
      maxZoom: 19,
      maxBoundsViscosity: 1,
      scrollWheelZoom: true,
      zoomControl: true,
      preferCanvas: true,
    });
    mapRef.current = map;
    layersRef.current = L.layerGroup().addTo(map);

    L.tileLayer(
      process.env.NEXT_PUBLIC_MAP_TILE_URL ??
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    ).addTo(map);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => map.invalidateSize({ pan: false }))
        : null;
    resizeObserver?.observe(container);
    const frame = window.requestAnimationFrame(() =>
      map.invalidateSize({ pan: false }),
    );

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      layersRef.current = null;
      if (mapRef.current === map) mapRef.current = null;
      map.off();
      map.remove();
    };
    // Map instance stays mounted; changing the selected area updates it below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(center)]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !center) return;

    const latitudeDelta = radiusMeters / 111_320;
    const longitudeDelta =
      radiusMeters /
      (111_320 * Math.max(Math.cos((center.latitude * Math.PI) / 180), 0.15));

    const southWest: L.LatLngTuple = [
      Math.max(-85, center.latitude - latitudeDelta),
      Math.max(-180, center.longitude - longitudeDelta),
    ];
    const northEast: L.LatLngTuple = [
      Math.min(85, center.latitude + latitudeDelta),
      Math.min(180, center.longitude + longitudeDelta),
    ];

    
map.setMinZoom(12);
map.setMaxBounds(L.latLngBounds(southWest, northEast));
    

    const previous = lastCenterRef.current;
    const changedSearchArea =
      !previous ||
      previous.kind !== center.kind ||
      (center.kind === "searched" &&
        (previous.latitude !== center.latitude || previous.longitude !== center.longitude));

    if (changedSearchArea) {
      map.setView([center.latitude, center.longitude], 12, { animate: false });
    } else if (center.kind === "current" &&
      (previous.latitude !== center.latitude || previous.longitude !== center.longitude)) {
      // Follow a moving GPS fix without resetting a zoom level the user chose.
      map.panTo([center.latitude, center.longitude], { animate: false });
    }

    lastCenterRef.current = {
      latitude: center.latitude,
      longitude: center.longitude,
      kind: center.kind,
    };
  }, [center?.latitude, center?.longitude, center?.kind, radiusMeters]);

  useEffect(() => {
    const map = mapRef.current;
    const layers = layersRef.current;
    if (!map || !layers || !center) return;

    layers.clearLayers();
    L.circle([center.latitude, center.longitude], {
      radius: radiusMeters,
      color: "#2563eb",
      weight: 2,
      opacity: 0.8,
      fillColor: "#2563eb",
      fillOpacity: 0.045,
      dashArray: "6 6",
    }).addTo(layers);

    if (deviceLocation && deviceDistance !== null && deviceDistance <= radiusMeters) {
      L.marker([deviceLocation.latitude, deviceLocation.longitude], {
        icon: userIcon,
        zIndexOffset: 1000,
      })
        .bindPopup(
          `Your live device location${Number.isFinite(deviceLocation.accuracyMeters) ? `<br>Accuracy ±${Math.round(deviceLocation.accuracyMeters ?? 0)} m` : ""}`,
        )
        .addTo(layers);
    }

    for (const facility of facilities) {
      const isHealthcare = /hospital|clinic|health|doctor|medical|dental/i.test(
        facility.type,
      );
      L.marker([facility.latitude, facility.longitude], {
        icon: isHealthcare ? healthcareIcon : shelterIcon,
      })
        .bindPopup(
          `<strong>${escapeHtml(facility.name)}</strong><br>${escapeHtml(facility.type)}`,
        )
        .addTo(layers);
    }

    window.requestAnimationFrame(() => map.invalidateSize({ pan: false }));
  }, [
    center?.latitude,
    center?.longitude,
    deviceLocation?.latitude,
    deviceLocation?.longitude,
    deviceLocation?.accuracyMeters,
    deviceDistance,
    facilities,
    radiusMeters,
  ]);

  if (!center) {
    return (
      <div className="grid aspect-square min-h-70 place-items-center rounded-xl border border-dashed border-(--line-strong) bg-(--surface-subtle) p-5 text-center">
        <div>
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl border border-(--line) bg-(--surface) text-(--text-muted)">
            <MapPinIcon />
          </span>
          <p className="mt-3 text-xs font-semibold text-(--ink)">Your local map</p>
          <p className="mt-1 text-[11px] leading-5 text-(--text-muted)">
            Search an area or enable device location to show facilities within 5 km.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative aspect-square min-h-70 w-full overflow-hidden rounded-xl border border-(--line) bg-[#e8e9e5]">
        <div
          ref={mapElementRef}
          className="absolute inset-0"
          role="img"
          aria-label="Pocket map showing shelters, healthcare facilities and device location within a five kilometre search radius"
        />
        <span className="pointer-events-none absolute left-2 top-2 z-[500] rounded-md border border-(--line) bg-(--surface)/95 px-2 py-1 text-[10px] font-semibold text-(--ink) shadow-sm">
          5 km search area
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-(--text-muted)">
        <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#2563eb]" />Your device</span>
        <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-[#16845b]" />Shelter</span>
        <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#b4534b]" />Healthcare</span>
      </div>
      {deviceDistance !== null && deviceDistance > radiusMeters && (
        <p className="text-[10px] leading-4 text-(--text-muted)">
          Your device is {deviceDistance >= 1000 ? `${(deviceDistance / 1000).toFixed(1)} km` : `${Math.round(deviceDistance)} m`} from this searched area, so its marker is outside this 5 km map.
        </p>
      )}
    </div>
  );
}

function MapPinIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
      <circle cx="12" cy="10" r="2.5" />
    </svg>
  );
}
