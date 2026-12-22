"use client";

import { useEffect, useMemo } from "react";
import {
  CircleMarker,
  MapContainer,
  Polyline,
  TileLayer,
  Tooltip,
  useMap,
} from "react-leaflet";

type RoadMapNode = { id: string; name: string; latitude: number; longitude: number };

type RoadMapEdge = {
  id: string;
  distanceMeters: number;
  travelMinutes: number;
  isClosed: boolean;
  fromNode: { id: string; name: string; latitude: number; longitude: number };
  toNode: { id: string; name: string; latitude: number; longitude: number };
};

function FitRoadBounds({ roads, nodes }: { roads: RoadMapEdge[]; nodes: RoadMapNode[] }) {
  const map = useMap();
  useEffect(() => {
    const points: [number, number][] = nodes.length
      ? nodes.map((node) => [node.latitude, node.longitude])
      : roads.flatMap((road) => [
          [road.fromNode.latitude, road.fromNode.longitude] as [number, number],
          [road.toNode.latitude, road.toNode.longitude] as [number, number],
        ]);
    if (points.length) map.fitBounds(points, { padding: [28, 28], maxZoom: 14 });
  }, [map, roads, nodes]);
  return null;
}

export default function RoadNetworkMap({ roads, nodes }: { roads: RoadMapEdge[]; nodes: RoadMapNode[] }) {
  const grouped = useMemo(() => {
    const pairs = new Map<string, RoadMapEdge[]>();
    for (const road of roads) {
      const key = [road.fromNode.id, road.toNode.id].sort().join("::");
      const list = pairs.get(key) ?? [];
      list.push(road);
      pairs.set(key, list);
    }
    return Array.from(pairs.entries()).map(([key, edges]) => {
      const forward = edges.some((edge) => edge.fromNode.id < edge.toNode.id);
      const reverse = edges.some((edge) => edge.fromNode.id > edge.toNode.id);
      const first = edges[0];
      const openCount = edges.filter((edge) => !edge.isClosed).length;
      const status = openCount === 0 ? "closed" : openCount === edges.length ? "open" : "partial";
      return {
        key,
        first,
        edges,
        bidirectional: forward && reverse,
        status,
      };
    });
  }, [roads]);



  const center: [number, number] = nodes.length
    ? [
        nodes.reduce((sum, node) => sum + node.latitude, 0) / nodes.length,
        nodes.reduce((sum, node) => sum + node.longitude, 0) / nodes.length,
      ]
    : [20, 0];

  return (
    <div className="overflow-hidden rounded-lg border border-(--line)">
      <MapContainer
        center={center}
        zoom={nodes.length ? 10 : 2}
        minZoom={2}
        maxZoom={18}
        scrollWheelZoom
        style={{ width: "100%", height: 390, background: "var(--surface-muted)" }}
      >
        <TileLayer
          url={process.env.NEXT_PUBLIC_MAP_TILE_URL ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png"}
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        />
        <FitRoadBounds roads={roads} nodes={nodes} />
        {grouped.map((group) => {
          const color = group.status === "closed" ? "#b85c52" : group.status === "partial" ? "#b38a4b" : "#568a70";
          const positions: [number, number][] = [
            [group.first.fromNode.latitude, group.first.fromNode.longitude],
            [group.first.toNode.latitude, group.first.toNode.longitude],
          ];
          return (
            <Polyline
              key={group.key}
              positions={positions}
              pathOptions={{ color, weight: 5, opacity: 0.88, lineCap: "round" }}
            >
              <Tooltip sticky>
                <strong>{group.first.fromNode.name} {group.bidirectional ? "↔" : "→"} {group.first.toNode.name}</strong>
                <br />{group.bidirectional ? "Both directions" : "One direction"}
                <br />{group.status === "partial" ? "Direction status differs" : group.status === "closed" ? "Closed" : "Operational"}
                <br />{group.edges.length} {group.edges.length === 1 ? "segment" : "segments"}
              </Tooltip>
            </Polyline>
          );
        })}
        {nodes.map((node) => (
          <CircleMarker
            key={node.id}
            center={[node.latitude, node.longitude]}
            radius={4}
            pathOptions={{ color: "#f7f5ef", weight: 2, fillColor: "#343b39", fillOpacity: 1 }}
          >
            <Tooltip>{node.name}</Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
      <div className="flex flex-wrap items-center gap-4 border-t border-(--line) bg-(--surface) px-3 py-2 text-[12px] text-(--text-muted)">
        <span className="inline-flex items-center gap-2"><i className="size-2 rounded-full bg-[#568a70]"/> Operational</span>
        <span className="inline-flex items-center gap-2"><i className="size-2 rounded-full bg-[#b38a4b]"/> Mixed direction status</span>
        <span className="inline-flex items-center gap-2"><i className="size-2 rounded-full bg-[#b85c52]"/> Closed</span>
        <span className="ml-auto">Reciprocal links are grouped visually</span>
      </div>
    </div>
  );
}
