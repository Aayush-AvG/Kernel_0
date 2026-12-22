"use client";

import dynamic from "next/dynamic";
import type { MapLocation } from "./incident-location-map-client";

type Props = {
  position: MapLocation | null;
  onSelect: (position: MapLocation) => void;
};

const Map = dynamic(
  () => import("./incident-location-map-client"),
  {
    ssr: false,
    loading: () => (
      <div className="grid h-92.5 place-items-center rounded-xl border border-stone-200 bg-stone-100 text-sm text-stone-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400">
        Loading geographic map...
      </div>
    ),
  },
);

export default function IncidentLocationMap(props: Props) {
  return <Map {...props} />;
}