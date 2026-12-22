"use client";

import { useEffect } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from "react-leaflet";

export type TriageMapPoint = { id: string; name: string; latitude: number; longitude: number };

type Props = {
  origin: { latitude: number; longitude: number; label: string };
  routePoints: TriageMapPoint[];
  destination: { latitude: number; longitude: number; name: string };
};

const originIcon = L.divIcon({ className: "", html: '<div style="width:16px;height:16px;border:3px solid white;border-radius:50%;background:#2563eb;box-shadow:0 1px 7px #0008"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
const destinationIcon = L.divIcon({ className: "", html: '<div style="width:18px;height:18px;border:3px solid white;border-radius:5px;background:#16845b;box-shadow:0 1px 7px #0008"></div>', iconSize: [18, 18], iconAnchor: [9, 9] });

function FitRoute({ positions }: { positions: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (positions.length > 1) map.fitBounds(positions, { padding: [32, 32], maxZoom: 15 });
    else if (positions[0]) map.setView(positions[0], 14);
  }, [map, positions]);
  return null;
}

export default function TriageRouteMap({ origin, routePoints, destination }: Props) {
  const route = routePoints.map((point) => [point.latitude, point.longitude] as [number, number]);
  const positions: [number, number][] = [
    [origin.latitude, origin.longitude],
    ...route,
    [destination.latitude, destination.longitude],
  ];
  const center: [number, number] = positions[0] ?? [20, 0];

  return (
    <div className="overflow-hidden rounded-xl border border-(--line)">
      <MapContainer center={center} zoom={12} scrollWheelZoom style={{ height: 320, width: "100%", background: "#e8e9e5" }}>
        <TileLayer url={process.env.NEXT_PUBLIC_MAP_TILE_URL ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png"} attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' />
        <FitRoute positions={positions} />
        <Polyline positions={positions} pathOptions={{ color: "#2563eb", weight: 5, opacity: 0.82, dashArray: "8 7" }} />
        <Marker position={[origin.latitude, origin.longitude]} icon={originIcon}><Popup>Reported location: {origin.label}</Popup></Marker>
        <Marker position={[destination.latitude, destination.longitude]} icon={destinationIcon}><Popup>Recommended destination: {destination.name}</Popup></Marker>
      </MapContainer>
    </div>
  );
}
