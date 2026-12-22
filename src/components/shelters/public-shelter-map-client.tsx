"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import L from "leaflet";
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import { LocateFixed } from "lucide-react";

type MapLocation = {
  latitude: number;
  longitude: number;
  label: string;
  kind: "current" | "searched";
};

type MapFacility = {
  id: string;
  sourceRef: string;
  name: string;
  type: string;
  latitude: number;
  longitude: number;
};

export type PublicShelterMapProps = {
  searchLocation: MapLocation | null;
  deviceLocation: {
    latitude: number;
    longitude: number;
    accuracyMeters?: number;
  } | null;
  facilities: MapFacility[];
  loading: boolean;
};

const shelterIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:17px;height:17px;border:3px solid #fff;border-radius:50%;background:#16845c;box-shadow:0 1px 8px #0008"></span>',
  iconSize: [17, 17],
  iconAnchor: [8.5, 8.5],
});

const healthcareIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:18px;height:18px;border:3px solid #fff;border-radius:5px;background:#b64b45;box-shadow:0 1px 8px #0008"></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

const deviceIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:21px;height:21px;border:4px solid #fff;border-radius:50%;background:#2563eb;box-shadow:0 1px 10px #0009,0 0 0 7px #2563eb35"></span>',
  iconSize: [21, 21],
  iconAnchor: [10.5, 10.5],
});

const searchIcon = L.divIcon({
  className: "",
  html: '<span style="display:block;width:17px;height:17px;border:3px solid #fff;border-radius:4px;background:#7c3aed;box-shadow:0 1px 8px #0008"></span>',
  iconSize: [17, 17],
  iconAnchor: [8.5, 8.5],
});

function routeHref(facility: MapFacility) {
  const params = new URLSearchParams({
    destinationLat: String(facility.latitude),
    destinationLon: String(facility.longitude),
    destinationName: facility.name,
  });

  return `/routes?${params.toString()}`;
}

function MapCamera({
  searchLocation,
  facilitiesKey,
  facilities,
  deviceLocation,
  recenterDeviceRequest,
}: {
  searchLocation: MapLocation | null;
  facilitiesKey: string;
  facilities: MapFacility[];
  deviceLocation: { latitude: number; longitude: number } | null;
  recenterDeviceRequest: number;
}) {
  const map = useMap();
  const previousRecenterRequestRef = useRef(recenterDeviceRequest);

  useEffect(() => {
    if (previousRecenterRequestRef.current === recenterDeviceRequest) return;
    previousRecenterRequestRef.current = recenterDeviceRequest;
    if (!deviceLocation) return;
    map.setView(
      [deviceLocation.latitude, deviceLocation.longitude],
      Math.max(map.getZoom(), 12),
      { animate: true },
    );
  }, [
    map,
    recenterDeviceRequest,
    deviceLocation?.latitude,
    deviceLocation?.longitude,
  ]);

  useEffect(() => {
    if (!searchLocation) return;

    if (facilities.length > 0) {
      const points: [number, number][] = facilities.map((facility) => [
        facility.latitude,
        facility.longitude,
      ]);

      points.push([
        searchLocation.latitude,
        searchLocation.longitude,
      ]);

      map.fitBounds(L.latLngBounds(points), {
        padding: [36, 36],
        maxZoom: 14,
      });
      return;
    }

    map.setView(
      [searchLocation.latitude, searchLocation.longitude],
      12,
      { animate: true },
    );
  }, [
    map,
    searchLocation?.latitude,
    searchLocation?.longitude,
    facilitiesKey,
    facilities,
  ]);

  return null;
}

export default function PublicShelterMapClient({
  searchLocation,
  deviceLocation,
  facilities,
  loading,
}: PublicShelterMapProps) {
  const facilitiesKey = useMemo(
    () => facilities.map((facility) => facility.sourceRef).join("|"),
    [facilities],
  );
  const [recenterDeviceRequest, setRecenterDeviceRequest] = useState(0);

  const initialCenter: [number, number] = searchLocation
    ? [searchLocation.latitude, searchLocation.longitude]
    : deviceLocation
      ? [deviceLocation.latitude, deviceLocation.longitude]
      : [20, 0];

  return (
    <section className="space-y-3 rounded-xl border border-(--line) bg-(--surface) p-3 shadow-(--shadow-sm) sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div>
          <h2 className="text-sm font-semibold text-(--ink)">
            Facility locations
          </h2>
          <p className="mt-1 text-[11px] text-(--text-muted)">
            Live device position is blue. Shelters are green; healthcare facilities are red. The map shows up to 120 nearby candidates; the result cards remain paginated.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2 text-[11px] font-medium text-(--text-muted)">
            <LocateFixed size={13} />
            {deviceLocation ? "Device GPS active" : "Device GPS unavailable"}
          </span>
          <button
            type="button"
            onClick={() => setRecenterDeviceRequest((value) => value + 1)}
            disabled={!deviceLocation}
            className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-(--line) px-3 text-[11px] font-semibold text-(--ink) disabled:cursor-not-allowed disabled:opacity-40"
          >
            <LocateFixed size={13} />
            Center on me
          </button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-lg border border-(--line)">
        <MapContainer
          center={initialCenter}
          zoom={searchLocation || deviceLocation ? 12 : 2}
          minZoom={2}
          maxZoom={19}
          scrollWheelZoom
          style={{
            height: "min(52vh, 470px)",
            minHeight: 320,
            width: "100%",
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

          <MapCamera
            searchLocation={searchLocation}
            facilitiesKey={facilitiesKey}
            facilities={facilities}
            deviceLocation={deviceLocation}
            recenterDeviceRequest={recenterDeviceRequest}
          />

          {facilities.map((facility) => {
            const isHealthcare = /hospital|clinic|health|doctor|medical|healthcare/i.test(
              `${facility.type} ${facility.name}`,
            );

            return (
              <Marker
                key={facility.sourceRef || facility.id}
                position={[facility.latitude, facility.longitude]}
                icon={isHealthcare ? healthcareIcon : shelterIcon}
              >
                <Popup maxWidth={280}>
                  <div className="min-w-0 text-[12px]">
                    <strong className="block text-sm">{facility.name}</strong>
                    <span className="mt-1 block text-[11px] text-zinc-500">
                      {facility.type}
                    </span>
                    <Link
                      href={routeHref(facility)}
                      className="mt-3 inline-flex min-h-8 items-center rounded-md bg-emerald-700 px-3 text-[11px] font-semibold text-white no-underline"
                    >
                      Plan route to this facility
                    </Link>
                  </div>
                </Popup>
              </Marker>
            );
          })}

          {searchLocation?.kind === "searched" && (
            <Marker
              position={[
                searchLocation.latitude,
                searchLocation.longitude,
              ]}
              icon={searchIcon}
            >
              <Popup>Selected search area: {searchLocation.label}</Popup>
            </Marker>
          )}

          {deviceLocation && (
            <Marker
              position={[
                deviceLocation.latitude,
                deviceLocation.longitude,
              ]}
              icon={deviceIcon}
            >
              <Popup>
                <strong>Current device location</strong>
                {Number.isFinite(deviceLocation.accuracyMeters) && (
                  <span className="mt-1 block text-[11px] text-zinc-500">
                    Reported accuracy: ±{Math.round(deviceLocation.accuracyMeters ?? 0)} m
                  </span>
                )}
              </Popup>
            </Marker>
          )}
        </MapContainer>

        {loading && (
          <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded-lg border border-white/70 bg-white/95 px-3 py-2 text-[11px] font-semibold text-slate-800 shadow-md">
            Updating facility markers…
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-4 rounded-lg border border-(--line) bg-(--surface-subtle) p-3 text-[11px] text-(--text-muted)">
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-emerald-700" />
          Shelter / assembly point
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-sm bg-[#b64b45]" />
          Hospital / healthcare
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-full bg-blue-600" />
          Live device location
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-3 w-3 rounded-sm bg-violet-600" />
          Searched location
        </span>
      </div>

      <p className="px-1 text-[10px] leading-5 text-(--text-muted)">
        Facility markers are mapped candidates, not confirmation that a site is open, safe or accepting evacuees. Distance figures are straight-line estimates from the device GPS, not road distances. When you search another city, discovery results stay there; use Center on me to view your live device marker.
      </p>
    </section>
  );
}
