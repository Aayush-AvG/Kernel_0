"use client";

import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";

export type RouteMapPoint = {
  latitude: number;
  longitude: number;
  label: string;
};

export type PublicRouteMapProps = {
  origin: RouteMapPoint | null;
  destination: RouteMapPoint | null;
  coordinates: [number, number][];
  loading?: boolean;
};

const originIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:18px;height:18px;border:3px solid #fff;border-radius:50%;background:#2463eb;box-shadow:0 1px 8px #0008"></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const destinationIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:19px;height:19px;border:3px solid #fff;border-radius:5px;background:#16845b;box-shadow:0 1px 8px #0008"></span>',
  iconSize: [19, 19],
  iconAnchor: [9.5, 9.5],
});

const DEFAULT_CENTER: L.LatLngExpression = [20, 0];

export default function PublicRouteMapClient({
  origin,
  destination,
  coordinates,
  loading = false,
}: PublicRouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  const routeLatLngs = useMemo(
    () =>
      coordinates
        .filter(
          ([longitude, latitude]) =>
            Number.isFinite(latitude) &&
            Number.isFinite(longitude) &&
            latitude >= -90 &&
            latitude <= 90 &&
            longitude >= -180 &&
            longitude <= 180,
        )
        .map(([longitude, latitude]) => [latitude, longitude] as L.LatLngTuple),
    [coordinates],
  );

  // Own the Leaflet lifecycle directly. Keeping one stable map instance avoids
  // React-Leaflet container reuse errors during route-state changes and HMR.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const initialPoint = origin ?? destination;
    const initialCenter: L.LatLngExpression = initialPoint
      ? [initialPoint.latitude, initialPoint.longitude]
      : DEFAULT_CENTER;

    const map = L.map(container, {
      center: initialCenter,
      zoom: initialPoint ? 12 : 2,
      minZoom: 2,
      maxZoom: 19,
      scrollWheelZoom: true,
      zoomControl: true,
      preferCanvas: true,
    });

    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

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

    const resizeFrame = window.requestAnimationFrame(() =>
      map.invalidateSize({ pan: false }),
    );

    return () => {
      window.cancelAnimationFrame(resizeFrame);
      resizeObserver?.disconnect();
      layerRef.current = null;
      if (mapRef.current === map) mapRef.current = null;
      map.off();
      map.remove();
    };
    // The map is deliberately created once; changing points updates layers below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    const markerPoints: L.LatLngTuple[] = [];

    if (origin) {
      const position: L.LatLngTuple = [origin.latitude, origin.longitude];
      markerPoints.push(position);
      L.marker(position, { icon: originIcon })
        .bindPopup(`Route origin: ${escapeHtml(origin.label)}`)
        .addTo(layer);
    }

    if (destination) {
      const position: L.LatLngTuple = [
        destination.latitude,
        destination.longitude,
      ];
      markerPoints.push(position);
      L.marker(position, { icon: destinationIcon })
        .bindPopup(`Destination: ${escapeHtml(destination.label)}`)
        .addTo(layer);
    }

    if (routeLatLngs.length > 1) {
      L.polyline(routeLatLngs, {
        color: "#2463eb",
        weight: 5,
        opacity: 0.9,
        lineCap: "round",
        lineJoin: "round",
      }).addTo(layer);

      map.fitBounds(L.latLngBounds(routeLatLngs), {
        padding: [38, 38],
        maxZoom: 16,
        animate: false,
      });
      return;
    }

    if (markerPoints.length > 1) {
      map.fitBounds(L.latLngBounds(markerPoints), {
        padding: [42, 42],
        maxZoom: 14,
        animate: false,
      });
    } else if (markerPoints.length === 1) {
      map.setView(markerPoints[0], 13, { animate: false });
    }
  }, [origin, destination, routeLatLngs]);

  return (
    <div className="relative overflow-hidden rounded-xl border border-(--line) bg-[#e8e9e5]">
      <div
        ref={containerRef}
        role="img"
        aria-label="Interactive route map showing the selected origin, destination and road route"
        className="w-full"
        style={{ height: "min(58vh, 560px)", minHeight: 340 }}
      />
      {loading && (
        <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded-lg border border-(--line) bg-(--surface)/95 px-3 py-2 text-xs font-medium text-(--ink) shadow-sm">
          Calculating road route…
        </div>
      )}
      {!origin && !destination && (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 z-[500] rounded-lg border border-(--line) bg-(--surface)/95 px-3 py-2 text-center text-xs text-(--text-muted) shadow-sm">
          Choose a destination or starting point to centre the map.
        </div>
      )}
    </div>
  );
}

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
