"use client";
import dynamic from "next/dynamic";
import type { TrackingMapProps } from "./tracking-map-client";

const Map = dynamic(() => import("./tracking-map-client"), {
  ssr: false,
  loading: () => <div className="h-105 animate-pulse rounded-xl bg-(--surface-muted)" />,
});

export default function TrackingMap(props: TrackingMapProps) {
  return <Map {...props} />;
}
