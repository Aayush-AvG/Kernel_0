"use client";

import dynamic from "next/dynamic";

const Map = dynamic(() => import("./global-shelter-map-client"), {
  ssr: false,
  loading: () => <div className="h-[70vh] min-h-105 animate-pulse rounded-xl border border-(--line) bg-(--surface-muted)" />,
});

export default function GlobalShelterMap() {
  return <Map />;
}
