"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";

export type TrackingMapPoint = { id: string; name: string; latitude: number; longitude: number };
export type TrackingMapProps = {
  route: TrackingMapPoint[];
  origin: TrackingMapPoint;
  destination: TrackingMapPoint;
  current: { latitude: number; longitude: number; accuracyMeters: number | null } | null;
};

const currentIcon = L.divIcon({ className: "", html: '<div style="width:21px;height:21px;border:4px solid white;border-radius:50%;background:#2563eb;box-shadow:0 0 0 7px #2563eb33,0 1px 8px #0008"></div>', iconSize: [21, 21], iconAnchor: [10, 10] });
const destinationIcon = L.divIcon({ className: "", html: '<div style="width:19px;height:19px;border:3px solid white;border-radius:5px;background:#16845b;box-shadow:0 1px 8px #0008"></div>', iconSize: [19, 19], iconAnchor: [9, 9] });

function Bounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || points.length === 0) return;
    if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 15 });
    else map.setView(points[0], 14);
    fitted.current = true;
  }, [map, points]);
  return null;
}

export default function TrackingMapClient({ route, origin, destination, current }: TrackingMapProps) {
  const routePositions = route.map((item) => [item.latitude, item.longitude] as [number, number]);
  const positions: [number, number][] = [[origin.latitude, origin.longitude], ...routePositions, [destination.latitude, destination.longitude], ...(current ? [[current.latitude, current.longitude] as [number, number]] : [])];
  return <div className="overflow-hidden rounded-xl border border-(--line)"><MapContainer center={[origin.latitude, origin.longitude]} zoom={13} scrollWheelZoom style={{ width: "100%", height: 420, background: "#e7e8e3" }}><TileLayer url={process.env.NEXT_PUBLIC_MAP_TILE_URL ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png"} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' /><Bounds points={positions} /><Polyline positions={[[origin.latitude, origin.longitude], ...routePositions, [destination.latitude, destination.longitude]]} pathOptions={{ color: "#2563eb", weight: 5, opacity: .85 }} /><Marker position={[origin.latitude, origin.longitude]}><Popup>Evacuation pickup: {origin.name}</Popup></Marker><Marker position={[destination.latitude, destination.longitude]} icon={destinationIcon}><Popup>Destination: {destination.name}</Popup></Marker>{current && <Marker position={[current.latitude, current.longitude]} icon={currentIcon}><Popup>Latest shared location{current.accuracyMeters ? ` · ±${Math.round(current.accuracyMeters)} m` : ""}</Popup></Marker>}</MapContainer></div>;
}
