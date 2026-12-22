"use client";

import { useEffect } from "react";
import L from "leaflet";
import {
  Circle,
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from "react-leaflet";

export type MapLocation = {
  latitude: number;
  longitude: number;
  accuracyMeters?: number | null;
};

type Props = {
  position: MapLocation | null;
  onSelect: (position: MapLocation) => void;
};

const incidentIcon = L.divIcon({
  className: "",
  html: `
    <div style="
      width: 27px;
      height: 27px;
      display: grid;
      place-items: center;
      border: 3px solid white;
      border-radius: 50% 50% 50% 0;
      background: #c44d3e;
      transform: rotate(-45deg);
      box-shadow: 0 2px 8px rgba(0,0,0,.32);
    ">
      <span style="
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: white;
      "></span>
    </div>
  `,
  iconSize: [27, 27],
  iconAnchor: [13, 27],
});

function MapClickHandler({
  onSelect,
}: {
  onSelect: Props["onSelect"];
}) {
  useMapEvents({
    click(event) {
      onSelect({
        latitude: event.latlng.lat,
        longitude: event.latlng.lng,
        accuracyMeters: null,
      });
    },
  });

  return null;
}

function MapRecenter({
  position,
}: {
  position: MapLocation | null;
}) {
  const map = useMap();

  useEffect(() => {
    if (!position) return;

    map.flyTo(
      [position.latitude, position.longitude],
      Math.max(map.getZoom(), 14),
      { duration: 0.35 },
    );
  }, [
    map,
    position?.latitude,
    position?.longitude,
  ]);

  return null;
}

export default function IncidentLocationMapClient({
  position,
  onSelect,
}: Props) {
  const initialCenter: [number, number] = position
    ? [position.latitude, position.longitude]
    : [20, 0];

  return (
    <div className="overflow-hidden rounded-xl border border-stone-200 dark:border-zinc-700">
      <MapContainer
        center={initialCenter}
        zoom={position ? 14 : 2}
        minZoom={2}
        maxZoom={19}
        scrollWheelZoom
        style={{
          width: "100%",
          height: "370px",
          background: "#e8e9e5",
        }}
      >
        <TileLayer
          url={
            process.env.NEXT_PUBLIC_MAP_TILE_URL ??
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          }
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />

        <MapClickHandler onSelect={onSelect} />
        <MapRecenter position={position} />

        {position && (
          <>
            {position.accuracyMeters &&
              position.accuracyMeters > 0 && (
                <Circle
                  center={[
                    position.latitude,
                    position.longitude,
                  ]}
                  radius={position.accuracyMeters}
                  pathOptions={{
                    color: "#497caa",
                    weight: 1,
                    fillColor: "#6da1ca",
                    fillOpacity: 0.15,
                  }}
                />
              )}

            <Marker
              position={[
                position.latitude,
                position.longitude,
              ]}
              icon={incidentIcon}
              draggable
              eventHandlers={{
                dragend(event) {
                  const marker = event.target as L.Marker;
                  const point = marker.getLatLng();

                  onSelect({
                    latitude: point.lat,
                    longitude: point.lng,
                    accuracyMeters: null,
                  });
                },
              }}
            >
              <Popup>Selected incident location</Popup>
            </Marker>
          </>
        )}
      </MapContainer>
    </div>
  );
}