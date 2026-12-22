
"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import PageHeader from "@/components/ui/page-header";
import { motion } from "motion/react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Loader2,
  MapPin,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Route,
  Search,
  X,
} from "lucide-react";

type Road = {
  id: string;
  distanceMeters: number;
  travelMinutes: number;
  isClosed: boolean;
  fromNode: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
  };
  toNode: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
  };
};

type RoadNode = { id: string; name: string; latitude: number; longitude: number };

const RoadNetworkMap = dynamic(() => import("@/components/roads/road-network-map"), {
  ssr: false,
  loading: () => <div className="grid h-97.5 place-items-center rounded-lg border border-(--line) bg-(--surface-subtle) text-[12px] text-(--text-muted)">Loading road map…</div>,
});

type RoadResponse = {
  roads: Road[];
  nodes: RoadNode[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  counts: {
    all: number;
    open: number;
    closed: number;
  };
};

type Filter = "ALL" | "OPEN" | "CLOSED";

export default function RoadOperations({ incidentId }: { incidentId: string }) {
  const [data, setData] = useState<RoadResponse | null>(null);
  const [mapRoads, setMapRoads] = useState<Road[]>([]);
  const [nodes, setNodes] = useState<RoadNode[]>([]);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Road | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Road | null>(null);
  const [closeTarget, setCloseTarget] = useState<Road | null>(null);
  const [fromNodeId, setFromNodeId] = useState("");
  const [toNodeId, setToNodeId] = useState("");
  const [distanceMeters, setDistanceMeters] = useState("500");
  const [travelMinutes, setTravelMinutes] = useState("5");
  const [editDistance, setEditDistance] = useState("500");
  const [editTravel, setEditTravel] = useState("5");

  const loadRoads = useCallback(async (options?: { silent?: boolean }) => {
    if (options?.silent) setRefreshing(true);
    else setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        incidentId,
        page: String(page),
        pageSize: "15",
        status: filter,
      });
      if (search.trim()) params.set("q", search.trim());

      const response = await fetch(`/api/roads?${params.toString()}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to load roads.");
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [incidentId, page, filter, search]);

  const loadMap = useCallback(async () => {
    try {
      const params = new URLSearchParams({ incidentId, page: "1", pageSize: "2000", status: "ALL" });
      const response = await fetch(`/api/roads?${params.toString()}`, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Failed to load the road map.");
      setNodes(result.nodes ?? []);
      setMapRoads(result.roads ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the road map.");
    }
  }, [incidentId]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      loadRoads();
    }, 250);

    return () => clearTimeout(timeout);
  }, [loadRoads]);

  useEffect(() => {
    void loadMap();
  }, [loadMap]);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  async function toggleRoad(road: Road, nextStatus = !road.isClosed) {

    setUpdating(road.id);
    setError("");
    setMessage("");

    try {
      const response = await fetch(`/api/roads/${road.id}?incidentId=${encodeURIComponent(incidentId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isClosed: nextStatus }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update road.");
      }

      setMessage(result.replanWarning
        ? `${result.message} Retry the plan from the incident overview.`
        : `Road ${nextStatus ? "closed" : "reopened"}. Evacuation plan recalculated.`);

      await Promise.all([loadRoads({ silent: true }), loadMap()]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update road.",
      );
    } finally {
      setUpdating(null);
    }
  }

  async function createRoad(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fromNodeId || !toNodeId || fromNodeId === toNodeId) {
      setError("Choose two different nodes for this road segment.");
      return;
    }
    setUpdating("new"); setError(""); setMessage("");
    try {
      const response = await fetch("/api/roads", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ incidentId, fromNodeId, toNodeId, distanceMeters: Number(distanceMeters), travelMinutes: Number(travelMinutes) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to add road.");
      setShowCreate(false); setFromNodeId(""); setToNodeId("");
      setMessage(result.replanWarning ? `${result.message} Retry the plan from the incident overview.` : "Road segment added. The evacuation plan was recalculated.");
      await Promise.all([loadRoads({ silent: true }), loadMap()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add road.");
    } finally { setUpdating(null); }
  }

  function beginEdit(road: Road) {
    setEditing(road); setEditDistance(String(road.distanceMeters)); setEditTravel(String(road.travelMinutes));
  }

  async function saveRoadEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setUpdating(editing.id); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/roads/${editing.id}?incidentId=${encodeURIComponent(incidentId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ distanceMeters: Number(editDistance), travelMinutes: Number(editTravel) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to update road.");
      setEditing(null); setMessage(result.replanWarning ? `${result.message} Retry the plan from the incident overview.` : "Road details updated. The evacuation plan was recalculated.");
      await Promise.all([loadRoads({ silent: true }), loadMap()]);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to update road."); }
    finally { setUpdating(null); }
  }

  async function deleteRoad() {
    if (!deleteTarget || updating) return;
    const target = deleteTarget; setUpdating(target.id); setError(""); setMessage("");
    try {
      const response = await fetch(`/api/roads/${target.id}?incidentId=${encodeURIComponent(incidentId)}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to remove road.");
      setDeleteTarget(null); setMessage(result.replanWarning ? `${result.message} Retry the plan from the incident overview.` : "Road segment removed. The evacuation plan was recalculated.");
      await Promise.all([loadRoads({ silent: true }), loadMap()]);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to remove road."); }
    finally { setUpdating(null); }
  }

  const counts = data?.counts ?? { all: 0, open: 0, closed: 0 };

  return (
    <div className="mx-auto w-full max-w-375 space-y-7 pb-10">
      <PageHeader
        title="Road network"
        description="Road links, closures and travel estimates for this incident."
        actions={
          <>
            <button type="button" onClick={() => setShowCreate(true)} disabled={!nodes.length} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-(--accent) px-4 text-[12px] font-semibold text-(--accent-contrast) disabled:opacity-45">
              <Plus size={15}/> Add road segment
            </button>
            <button type="button" onClick={() => { void Promise.all([loadRoads({ silent: true }), loadMap()]); }} disabled={refreshing || loading} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-(--line) bg-(--surface) px-4 text-[12px] font-medium text-(--ink) transition hover:bg-(--surface-subtle) disabled:opacity-50">
              <RefreshCw size={15} className={refreshing ? "animate-spin" : ""}/>
              Refresh
            </button>
          </>
        }
      />

      {message && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={17} />
            {message}
          </div>
          <button onClick={() => setMessage("")} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          <div className="flex items-center gap-2">
            <AlertTriangle size={17} />
            {error}
          </div>
          <button onClick={() => setError("")} aria-label="Dismiss">
            <X size={16} />
          </button>
        </div>
      )}



      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-col gap-4 border-b border-zinc-200 p-4 dark:border-zinc-800 sm:p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                Road network
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                {data
                  ? `${data.total.toLocaleString("en-US")} matching segments`
                  : "Loading network data"}
              </p>
            </div>

            <div className="relative w-full sm:max-w-xs">
              <Search
                size={16}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
              />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search junctions..."
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-sm text-zinc-800 outline-none transition placeholder:text-zinc-400 focus:border-amber-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:focus:bg-zinc-950"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {([
              ["ALL", "All roads", counts.all],
              ["OPEN", "Operational", counts.open],
              ["CLOSED", "Closed", counts.closed],
            ] as const).map(([value, label, count]) => (
              <button
                key={value}
                onClick={() => setFilter(value)}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
                  filter === value
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                {label}
                <span className="ml-2 opacity-65">{count}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(320px,.95fr)] sm:p-5">
          <div className="min-w-0">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-(--ink)">Spatial network</h3>
              <span className="text-[12px] text-(--text-muted)">{mapRoads.length.toLocaleString("en-US")} directed links</span>
            </div>
            <RoadNetworkMap roads={mapRoads} nodes={nodes}/>
          </div>
          <div className="min-w-0 overflow-hidden rounded-lg border border-(--line)">
            <div className="border-b border-(--line) px-4 py-3">
              <h3 className="text-sm font-semibold text-(--ink)">Road segments</h3>
              <p className="mt-1 text-[12px] text-(--text-muted)">Manage availability and travel estimates.</p>
            </div>
        {loading && !data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 7 }).map((_, index) => (
              <div
                key={index}
                className="h-19 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900"
              />
            ))}
          </div>
        ) : data && data.roads.length > 0 ? (
          <>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {data.roads.map((road) => (
                <motion.div
                  layout
                  key={road.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col justify-between gap-4 px-4 py-4 transition hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40 sm:flex-row sm:items-center sm:px-5"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div
                      className={`mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl ${
                        road.isClosed
                          ? "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400"
                          : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
                      }`}
                    >
                      <MapPin size={17} />
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {road.fromNode.name}
                        </p>
                        <span className="text-zinc-400">→</span>
                        <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {road.toNode.name}
                        </p>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="flex items-center gap-1.5">
                          <Route size={13} />
                          {road.distanceMeters >= 1000
                            ? `${(road.distanceMeters / 1000).toFixed(2)} km`
                            : `${Math.round(road.distanceMeters)} m`}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Clock3 size={13} />
                          {road.travelMinutes} min
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3 pl-12 sm:pl-0">
                    <span
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        road.isClosed
                          ? "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                          : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                      }`}
                    >
                      {road.isClosed ? "Closed" : "Operational"}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => beginEdit(road)} disabled={updating !== null} aria-label={`Edit ${road.fromNode.name} to ${road.toNode.name}`} className="grid min-h-11 min-w-11 place-items-center rounded-md border border-(--line) text-(--ink-soft) hover:bg-(--surface-subtle) disabled:opacity-50"><Pencil size={14}/></button>
                      <button type="button" onClick={() => road.isClosed ? void toggleRoad(road, false) : setCloseTarget(road)} disabled={updating !== null} className="min-h-11 rounded-md border border-(--line) px-3 text-[12px] font-semibold text-(--ink-soft) transition hover:bg-(--surface-subtle) disabled:opacity-50">
                        {updating === road.id ? <Loader2 size={14} className="animate-spin"/> : road.isClosed ? "Reopen" : "Close"}
                      </button>
                      <button type="button" onClick={() => setDeleteTarget(road)} disabled={updating !== null} aria-label={`Remove ${road.fromNode.name} to ${road.toNode.name}`} className="grid min-h-11 min-w-11 place-items-center rounded-md border border-(--line) text-(--text-muted) hover:border-(--danger) hover:text-(--danger) disabled:opacity-50"><Trash2 size={14}/></button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>

            <div className="flex flex-col gap-3 border-t border-zinc-200 px-4 py-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between sm:px-5">
              <p className="text-xs text-zinc-500">
                Showing{" "}
                {((data.page - 1) * data.pageSize + 1).toLocaleString("en-US")}–
                {Math.min(data.page * data.pageSize, data.total).toLocaleString("en-US")}{" "}
                of {data.total.toLocaleString("en-US")} segments
              </p>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1 || loading}
                  className="flex min-h-11 items-center gap-1 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-35 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                >
                  <ChevronLeft size={15} />
                  Previous
                </button>

                <span className="min-w-20 text-center text-xs tabular-nums text-zinc-500">
                  Page {data.page} of {data.totalPages}
                </span>

                <button
                  onClick={() =>
                    setPage((current) =>
                      Math.min(data.totalPages, current + 1),
                    )
                  }
                  disabled={page >= data.totalPages || loading}
                  className="flex min-h-11 items-center gap-1 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-35 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                >
                  Next
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center justify-center px-5 py-16 text-center">
            <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 dark:bg-zinc-900">
              <Activity size={21} />
            </div>
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
              No road segments found
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Try changing the search or status filter.
            </p>
          </div>
        )}
          </div>
        </div>
      </section>

      {loading && data && <p className="text-center text-[12px] text-(--text-muted)">Updating road network…</p>}

      {showCreate && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !updating) setShowCreate(false); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="add-road-title" className="w-full max-w-lg rounded-xl border border-(--line) bg-(--surface-raised) p-5 shadow-(--shadow-lg)">
          <div className="flex items-center justify-between gap-3"><h2 id="add-road-title" className="text-lg font-semibold text-(--ink)">Add road segment</h2><button type="button" onClick={() => setShowCreate(false)} aria-label="Close" className="grid size-10 place-items-center rounded-md border border-(--line)"><X size={15}/></button></div>
          <form onSubmit={createRoad} className="mt-4 grid gap-3">
            <label className="grid gap-1 text-[12px] font-semibold text-(--ink-soft)">From node<select required value={fromNodeId} onChange={(event) => setFromNodeId(event.target.value)} className="min-h-11 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px]"> <option value="">Select start node</option>{nodes.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
            <label className="grid gap-1 text-[12px] font-semibold text-(--ink-soft)">To node<select required value={toNodeId} onChange={(event) => setToNodeId(event.target.value)} className="min-h-11 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px]"><option value="">Select end node</option>{nodes.filter((node) => node.id !== fromNodeId).map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
            <div className="grid grid-cols-2 gap-3"><label className="grid gap-1 text-[12px] font-semibold text-(--ink-soft)">Distance (metres)<input type="number" min="1" max="1000000" step="any" required value={distanceMeters} onChange={(event) => setDistanceMeters(event.target.value)} className="min-h-11 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px]"/></label><label className="grid gap-1 text-[12px] font-semibold text-(--ink-soft)">Travel time (minutes)<input type="number" min="0.1" max="10000" step="any" required value={travelMinutes} onChange={(event) => setTravelMinutes(event.target.value)} className="min-h-11 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px]"/></label></div>
            <p className="text-[12px] leading-5 text-(--text-muted)">Create the reverse direction separately only when the road is traversable both ways.</p>
            <div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setShowCreate(false)} className="min-h-11 rounded-md border border-(--line) px-4 text-[12px]">Cancel</button><button type="submit" disabled={updating !== null} className="min-h-11 rounded-md bg-(--accent) px-4 text-[12px] font-semibold text-(--accent-contrast) disabled:opacity-50">{updating === "new" ? "Adding…" : "Add segment"}</button></div>
          </form>
        </section>
      </div>}

      {editing && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !updating) setEditing(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="edit-road-title" className="w-full max-w-md rounded-xl border border-(--line) bg-(--surface-raised) p-5 shadow-(--shadow-lg)"><h2 id="edit-road-title" className="text-lg font-semibold text-(--ink)">Edit road details</h2><p className="mt-1 text-[12px] text-(--text-muted)">{editing.fromNode.name} → {editing.toNode.name}</p>
          <form onSubmit={saveRoadEdit} className="mt-4 grid gap-3"><label className="grid gap-1 text-[12px] font-semibold text-(--ink-soft)">Distance (metres)<input type="number" min="1" max="1000000" step="any" required value={editDistance} onChange={(event) => setEditDistance(event.target.value)} className="min-h-11 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px]"/></label><label className="grid gap-1 text-[12px] font-semibold text-(--ink-soft)">Travel time (minutes)<input type="number" min="0.1" max="10000" step="any" required value={editTravel} onChange={(event) => setEditTravel(event.target.value)} className="min-h-11 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px]"/></label><div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-md border border-(--line) px-4 text-[12px]">Cancel</button><button type="submit" disabled={updating !== null} className="min-h-11 rounded-md bg-(--accent) px-4 text-[12px] font-semibold text-(--accent-contrast)">Save changes</button></div></form>
        </section>
      </div>}

      {closeTarget && <div className="fixed inset-0 z-[110] grid place-items-center bg-black/55 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="close-road-title" className="w-full max-w-md rounded-xl border border-(--line) bg-(--surface-raised) p-5 shadow-(--shadow-lg)"><h2 id="close-road-title" className="text-lg font-semibold text-(--ink)">Close this road segment?</h2><p className="mt-2 text-[12px] leading-5 text-(--text-muted)">{closeTarget.fromNode.name} → {closeTarget.toNode.name} will be excluded from the next evacuation-plan calculation.</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setCloseTarget(null)} className="min-h-11 rounded-md border border-(--line) px-4 text-[12px]">Cancel</button><button type="button" onClick={() => { const target = closeTarget; setCloseTarget(null); void toggleRoad(target, true); }} className="min-h-11 rounded-md bg-(--danger) px-4 text-[12px] font-semibold text-white">Close road</button></div></section></div>}

      {deleteTarget && <div className="fixed inset-0 z-[110] grid place-items-center bg-black/55 p-4"><section role="alertdialog" aria-modal="true" aria-labelledby="delete-road-title" className="w-full max-w-md rounded-xl border border-(--line) bg-(--surface-raised) p-5 shadow-(--shadow-lg)"><h2 id="delete-road-title" className="text-lg font-semibold text-(--ink)">Remove this road segment?</h2><p className="mt-2 text-[12px] leading-5 text-(--text-muted)">This permanently removes {deleteTarget.fromNode.name} → {deleteTarget.toNode.name} from this incident network.</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setDeleteTarget(null)} className="min-h-11 rounded-md border border-(--line) px-4 text-[12px]">Cancel</button><button type="button" onClick={() => void deleteRoad()} disabled={updating !== null} className="min-h-11 rounded-md bg-(--danger) px-4 text-[12px] font-semibold text-white disabled:opacity-50">Remove permanently</button></div></section></div>}
    </div>
  );
}

