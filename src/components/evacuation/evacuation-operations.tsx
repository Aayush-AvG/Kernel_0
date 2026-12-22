"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
  Pencil,
} from "lucide-react";
import TrackingShareButton from "@/components/tracking/tracking-share-button";
import { EmergencyGuidanceCard, type EmergencyGuidance } from "@/components/ai/emergency-guidance-card";

type RequestStatus = "PENDING" | "ASSIGNED" | "EVACUATED" | "CANCELLED";
type Filter = "ALL" | RequestStatus;

type OriginOption = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
};

type Assignment = {
  id: string;
  people: number;
  route: unknown;
  status: string;
  shelter: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
  };
};

type EvacuationRequest = {
  id: string;
  people: number;
  priority: number;
  status: RequestStatus;
  originNode: OriginOption;
  assignments: Assignment[];
};

type RequestResponse = {
  requests: EvacuationRequest[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  counts: {
    all: number;
    pending: number;
    assigned: number;
    evacuated: number;
    cancelled: number;
  };
};

type Props = {
  incidentId: string;
};

export default function EvacuationOperations({ incidentId }: Props) {
  const [data, setData] = useState<RequestResponse | null>(null);
  const [originOptions, setOriginOptions] = useState<OriginOption[]>([]);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");
  const [nodeSearch, setNodeSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updating, setUpdating] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [emergencyGuidance, setEmergencyGuidance] = useState<EmergencyGuidance | null>(null);
  const [guidanceUnavailable, setGuidanceUnavailable] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [originNodeId, setOriginNodeId] = useState("");
  const [people, setPeople] = useState("10");
  const [priority, setPriority] = useState("3");

  const loadRequests = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);

    setError("");

    try {
      const params = new URLSearchParams({
        incidentId,
        page: String(page),
        status: filter,
      });

      if (search.trim()) params.set("q", search.trim());

      const response = await fetch(
        `/api/evacuation-requests?${params.toString()}`,
        { cache: "no-store" },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to load evacuation requests.");
      }

      setData(result as RequestResponse);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load requests.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [incidentId, page, filter, search]);

  const loadOrigins = useCallback(async (query: string) => {
    try {
      const params = new URLSearchParams({
        incidentId,
        includeOrigins: "1",
      });

      if (query.trim()) params.set("nodeSearch", query.trim());

      const response = await fetch(
        `/api/evacuation-requests?${params.toString()}`,
        { cache: "no-store" },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to load origin locations.");
      }

      setOriginOptions(result.originOptions ?? []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load origin locations.",
      );
    }
  }, [incidentId]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void loadRequests();
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [loadRequests]);

  useEffect(() => {
    let active = true;
    fetch(`/api/incidents/${incidentId}/safety-guidance`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as {
          status?: string;
          guidance?: EmergencyGuidance | null;
        };
        if (!active) return;
        if (result.status === "READY" && result.guidance) {
          setEmergencyGuidance(result.guidance);
          setGuidanceUnavailable(false);
        } else if (result.status === "UNAVAILABLE") {
          setEmergencyGuidance(null);
          setGuidanceUnavailable(true);
        }
      })
      .catch(() => {
        // The workspace still works when the guidance read is unavailable.
      });
    return () => { active = false; };
  }, [incidentId]);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadRequests(true);
      }
    }, 30000);

    return () => window.clearInterval(interval);
  }, [loadRequests]);

  useEffect(() => {
    if (!composerOpen) return;

    const timeout = window.setTimeout(() => {
      void loadOrigins(nodeSearch);
    }, 250);

    return () => window.clearTimeout(timeout);
  }, [composerOpen, nodeSearch, loadOrigins]);

  function openCreateForm() {
    setEmergencyGuidance(null);
    setGuidanceUnavailable(false);
    setEditingId(null);
    setOriginNodeId("");
    setPeople("10");
    setPriority("3");
    setNodeSearch("");
    setError("");
    setComposerOpen(true);
  }

  function openEditForm(item: EvacuationRequest) {
    setEditingId(item.id);
    setOriginNodeId(item.originNode.id);
    setPeople(String(item.people));
    setPriority(String(item.priority));
    setNodeSearch(item.originNode.name);

    setOriginOptions((current) => {
      if (current.some((node) => node.id === item.originNode.id)) {
        return current;
      }

      return [item.originNode, ...current];
    });

    setError("");
    setComposerOpen(true);
  }

  async function saveRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!originNodeId) {
      setError("Select an origin location.");
      return;
    }

    const parsedPeople = Number(people);
    const parsedPriority = Number(priority);

    if (
      !Number.isInteger(parsedPeople) ||
      parsedPeople < 1 ||
      parsedPeople > 100000
    ) {
      setError("People must be a whole number between 1 and 100,000.");
      return;
    }

    if (
      !Number.isInteger(parsedPriority) ||
      parsedPriority < 1 ||
      parsedPriority > 5
    ) {
      setError("Priority must be between 1 and 5.");
      return;
    }

    setSaving(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        editingId
          ? `/api/evacuation-requests/${editingId}`
          : "/api/evacuation-requests",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            editingId
              ? {
                  originNodeId,
                  people: parsedPeople,
                  priority: parsedPriority,
                }
              : {
                  incidentId,
                  originNodeId,
                  people: parsedPeople,
                  priority: parsedPriority,
                },
          ),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to save request.");
      }

      setComposerOpen(false);
      if (result.guidanceStatus) {
        setEmergencyGuidance(result.guidance ?? null);
        setGuidanceUnavailable(result.guidanceStatus === "UNAVAILABLE");
      }
      setMessage(
        result.message ||
          (editingId
            ? "Evacuation request updated and plan recalculated."
            : result.replanWarning
              ? "Request created. Automatic allocation needs a retry."
              : "Request created and added to the evacuation plan."),
      );

      await loadRequests(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save request.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(
    requestId: string,
    status: "CANCELLED" | "EVACUATED",
  ) {
    const prompt =
      status === "CANCELLED"
        ? "Cancel this request? Any active shelter allocation will be released and the remaining plan recalculated."
        : "Mark this request as evacuated? Its shelter allocation will be retained as completed occupancy.";

    if (!window.confirm(prompt)) return;

    setUpdating(requestId);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/evacuation-requests/${requestId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status }),
        },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to update request.");
      }

      setMessage(
        result.message ||
          (status === "CANCELLED"
            ? "Request cancelled."
            : "Evacuation marked as completed."),
      );

      await loadRequests(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update request.",
      );
    } finally {
      setUpdating(null);
    }
  }

  async function deleteRequest(requestId: string) {
    if (
      !window.confirm(
        "Permanently delete this request and its assignment records? This cannot be undone.",
      )
    ) {
      return;
    }

    setUpdating(requestId);
    setError("");
    setMessage("");

    try {
      const response = await fetch(
        `/api/evacuation-requests/${requestId}`,
        { method: "DELETE" },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Unable to delete request.");
      }

      setMessage("Request permanently deleted.");
      await loadRequests(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to delete request.",
      );
    } finally {
      setUpdating(null);
    }
  }

  const counts = data?.counts ?? {
    all: 0,
    pending: 0,
    assigned: 0,
    evacuated: 0,
    cancelled: 0,
  };

  const filters: { value: Filter; label: string; count: number }[] = [
    { value: "ALL", label: "All", count: counts.all },
    { value: "PENDING", label: "Pending", count: counts.pending },
    { value: "ASSIGNED", label: "Assigned", count: counts.assigned },
    { value: "EVACUATED", label: "Evacuated", count: counts.evacuated },
    { value: "CANCELLED", label: "Cancelled", count: counts.cancelled },
  ];

  return (
    <div className="mx-auto w-full max-w-375 space-y-7 pb-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-amber-600 dark:text-amber-400">
            <Users size={14} />
            Response coordination
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-100 sm:text-3xl">
            Evacuation requests
          </h1>

          <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-500 dark:text-zinc-400">
            Manage evacuation demand, shelter allocations and changing field
            conditions for this incident.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/incidents/${incidentId}`}
            className="inline-flex h-10 items-center rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            Command centre
          </Link>

          <button
            type="button"
            onClick={() => void loadRequests(true)}
            disabled={refreshing || loading}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RefreshCw
              size={15}
              className={refreshing ? "animate-spin" : ""}
            />
            Refresh
          </button>

          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 text-sm font-semibold text-white transition hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
          >
            <Plus size={16} />
            New request
          </button>
        </div>
      </div>

      {message && (
        <Notice
          type="success"
          message={message}
          onDismiss={() => setMessage("")}
        />
      )}

      {error && (
        <Notice
          type="error"
          message={error}
          onDismiss={() => setError("")}
        />
      )}

      {emergencyGuidance && <EmergencyGuidanceCard guidance={emergencyGuidance} />}
      {guidanceUnavailable && !emergencyGuidance && (
        <div role="status" className="rounded-lg border border-(--line) bg-(--surface) p-3 text-sm text-(--text-muted)">
          Gemini safety guidance could not be generated for this request. Follow local emergency-service instructions and use verified operational assignments only.
        </div>
      )}

      {composerOpen && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 sm:p-5">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                {editingId ? "Edit evacuation request" : "Register evacuation need"}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                Choose an origin from this incident's discovered road network.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="rounded-lg p-2 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-900 dark:hover:text-zinc-200"
              aria-label="Close request form"
            >
              <X size={17} />
            </button>
          </div>

          <form onSubmit={saveRequest} className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2 md:col-span-2">
              <label htmlFor="evacuation-origin-search" className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Search origin location
              </label>
              <div className="relative">
                <Search
                  size={15}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400"
                />
                <input
                  id="evacuation-origin-search"
                  value={nodeSearch}
                  onChange={(event) => setNodeSearch(event.target.value)}
                  placeholder="Search road node or named location..."
                  className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-sm text-zinc-800 outline-none transition placeholder:text-zinc-400 focus:border-amber-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:focus:bg-zinc-950"
                />
              </div>

              <label htmlFor="evacuation-origin-node" className="sr-only">Origin node</label>
              <select
                id="evacuation-origin-node"
                value={originNodeId}
                onChange={(event) => setOriginNodeId(event.target.value)}
                required
                className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 outline-none focus:border-amber-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <option value="">Select an origin node</option>
                {originOptions.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.name} · {node.latitude.toFixed(4)}, {node.longitude.toFixed(4)}
                  </option>
                ))}
              </select>

              <p className="text-[11px] text-zinc-400">
                Showing up to 60 matching nodes. The origin must belong to this incident.
              </p>
            </div>

            <div className="space-y-2">
              <label htmlFor="evacuation-people" className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Number of people
              </label>
              <input
                id="evacuation-people"
                type="number"
                min={1}
                max={100000}
                step={1}
                required
                value={people}
                onChange={(event) => setPeople(event.target.value)}
                className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 outline-none focus:border-amber-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="evacuation-priority" className="text-xs font-semibold text-zinc-600 dark:text-zinc-300">
                Priority
              </label>
              <select
                id="evacuation-priority"
                value={priority}
                onChange={(event) => setPriority(event.target.value)}
                className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-800 outline-none focus:border-amber-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <option value="1">1 · Standard</option>
                <option value="2">2 · Elevated</option>
                <option value="3">3 · High</option>
                <option value="4">4 · Very high</option>
                <option value="5">5 · Critical</option>
              </select>
            </div>

            <div className="flex flex-wrap justify-end gap-2 md:col-span-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                disabled={saving}
                className="h-10 rounded-xl border border-zinc-200 px-4 text-sm font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                Close
              </button>

              <button
                type="submit"
                disabled={saving || originOptions.length === 0}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 text-sm font-semibold text-white transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving && <Loader2 size={15} className="animate-spin" />}
                {editingId ? "Save changes" : "Create request"}
              </button>
            </div>
          </form>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <SummaryCard
          label="Total requests"
          value={counts.all}
          icon={<Users size={18} />}
          description="For this incident"
        />
        <SummaryCard
          label="Pending"
          value={counts.pending}
          icon={<Clock3 size={18} />}
          description="Awaiting allocation"
        />
        <SummaryCard
          label="Assigned"
          value={counts.assigned}
          icon={<MapPin size={18} />}
          description="Active shelter allocations"
        />
        <SummaryCard
          label="Evacuated"
          value={counts.evacuated}
          icon={<CheckCircle2 size={18} />}
          description="Completed evacuations"
        />
        <SummaryCard
          label="Cancelled"
          value={counts.cancelled}
          icon={<Ban size={18} />}
          description="Withdrawn requests"
        />
      </div>

      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="space-y-4 border-b border-zinc-200 p-4 dark:border-zinc-800 sm:p-5">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
                Request queue
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                {data
                  ? `${data.total.toLocaleString()} matching requests`
                  : "Loading requests"}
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
                placeholder="Search origin or request ID..."
                className="h-10 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-9 pr-3 text-sm text-zinc-800 outline-none transition placeholder:text-zinc-400 focus:border-amber-500 focus:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:focus:bg-zinc-950"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {filters.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setFilter(item.value)}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
                  filter === item.value
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                {item.label}
                <span className="ml-2 opacity-65">{item.count}</span>
              </button>
            ))}
          </div>
        </div>

        {loading && !data ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="h-28 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-900"
              />
            ))}
          </div>
        ) : data && data.requests.length > 0 ? (
          <>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-900">
              {data.requests.map((item) => {
                const activeAssignments = item.assignments.filter(
                  (assignment) => assignment.status === "ACTIVE",
                );

                const canEdit =
                  item.status === "PENDING" ||
                  item.status === "ASSIGNED";

                return (
                  <article
                    key={item.id}
                    className="space-y-4 px-4 py-5 transition hover:bg-zinc-50/70 dark:hover:bg-zinc-900/30 sm:px-5"
                  >
                    <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                          <MapPin size={18} />
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                              {item.originNode.name}
                            </h3>
                            <StatusBadge status={item.status} />
                          </div>

                          <p className="mt-1 break-all text-[11px] text-zinc-400">
                            Request {item.id}
                          </p>

                          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                            <span className="flex items-center gap-1.5">
                              <Users size={13} />
                              {item.people.toLocaleString()} people
                            </span>
                            <span>Priority {item.priority}/5</span>
                            <span>
                              {activeAssignments.length} active allocation
                              {activeAssignments.length === 1 ? "" : "s"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEditForm(item)}
                            disabled={updating !== null || saving}
                            className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
                          >
                            <Pencil size={13} />
                            Edit
                          </button>
                        )}

                        {item.status === "ASSIGNED" && (
                          <button
                            type="button"
                            onClick={() => void updateStatus(item.id, "EVACUATED")}
                            disabled={updating !== null}
                            className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {updating === item.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <CheckCircle2 size={14} />
                            )}
                            Mark evacuated
                          </button>
                        )}

                        {(item.status === "PENDING" ||
                          item.status === "ASSIGNED") && (
                          <button
                            type="button"
                            onClick={() => void updateStatus(item.id, "CANCELLED")}
                            disabled={updating !== null}
                            className="inline-flex h-9 items-center gap-2 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50 dark:border-red-900/70 dark:bg-zinc-950 dark:text-red-300 dark:hover:bg-red-950/40"
                          >
                            {updating === item.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Ban size={14} />
                            )}
                            Cancel request
                          </button>
                        )}

                        {(item.status === "PENDING" ||
                          item.status === "CANCELLED") && (
                          <button
                            type="button"
                            onClick={() => void deleteRequest(item.id)}
                            disabled={updating !== null}
                            className="inline-flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-xs font-semibold text-zinc-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:border-zinc-800 dark:hover:border-red-900 dark:hover:bg-red-950/30 dark:hover:text-red-300"
                          >
                            {updating === item.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Trash2 size={14} />
                            )}
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

                    {activeAssignments.length > 0 && (
                      <div className="ml-0 space-y-2 rounded-xl bg-zinc-50 p-3 dark:bg-zinc-900/60 sm:ml-13">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                          Active shelter allocations
                        </p>

                        {activeAssignments.map((assignment) => (
                          <div
                            key={assignment.id}
                            className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center"
                          >
                            <div>
                              <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                                {assignment.shelter.name}
                              </p>
                              <p className="mt-0.5 text-[11px] text-zinc-500">
                                {assignment.people.toLocaleString()} people
                              </p>
                            </div>

                            <div className="min-w-0 space-y-1 sm:text-right">
                              <p className="text-[11px] text-zinc-500">
                                {formatRoute(assignment.route)}
                              </p>
                              <TrackingShareButton assignmentId={assignment.id} />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {item.status === "PENDING" && (
                      <p className="ml-0 text-xs text-amber-700 dark:text-amber-400 sm:ml-13">
                        Awaiting a reachable shelter allocation.
                      </p>
                    )}

                    {item.status === "CANCELLED" && (
                      <p className="ml-0 text-xs text-zinc-500 sm:ml-13">
                        Withdrawn from the active evacuation plan.
                      </p>
                    )}
                  </article>
                );
              })}
            </div>

            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              totalPages={data.totalPages}
              onPageChange={setPage}
              disabled={loading}
            />
          </>
        ) : (
          <div className="flex flex-col items-center justify-center px-5 py-16 text-center">
            <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 dark:bg-zinc-900">
              <Users size={21} />
            </div>
            <p className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
              No evacuation requests found
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Register a request or change the current filters.
            </p>
          </div>
        )}
      </section>

      {loading && data && (
        <p className="text-center text-xs text-zinc-400">
          Updating request queue...
        </p>
      )}
    </div>
  );
}

function formatRoute(route: unknown) {
  if (!Array.isArray(route)) return "Route unavailable";

  const nodes = route.filter(
    (value): value is string => typeof value === "string",
  );

  if (!nodes.length) return "Route unavailable";
  if (nodes.length <= 3) return nodes.join(" → ");

  return `${nodes[0]} → … → ${nodes[nodes.length - 1]}`;
}

function StatusBadge({ status }: { status: RequestStatus }) {
  const styles: Record<RequestStatus, string> = {
    PENDING:
      "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
    ASSIGNED:
      "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
    EVACUATED:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
    CANCELLED:
      "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300",
  };

  const labels: Record<RequestStatus, string> = {
    PENDING: "Pending",
    ASSIGNED: "Assigned",
    EVACUATED: "Evacuated",
    CANCELLED: "Cancelled",
  };

  return (
    <span
      className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}

function SummaryCard({
  label,
  value,
  icon,
  description,
}: {
  label: string;
  value: number;
  icon: ReactNode;
  description: string;
}) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 sm:p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-500">{label}</span>
        <span className="text-zinc-400">{icon}</span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-100 tabular-nums">
        {value.toLocaleString()}
      </p>
      <p className="mt-1 text-xs text-zinc-500">{description}</p>
    </div>
  );
}

function Notice({
  type,
  message,
  onDismiss,
}: {
  type: "success" | "error";
  message: string;
  onDismiss: () => void;
}) {
  const success = type === "success";

  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
        success
          ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300"
          : "border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
      }`}
    >
      <div className="flex items-center gap-2">
        {success ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
        {message}
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss"
      >
        <X size={16} />
      </button>
    </div>
  );
}

function Pagination({
  page,
  pageSize,
  total,
  totalPages,
  onPageChange,
  disabled,
}: {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  disabled: boolean;
}) {
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col gap-3 border-t border-zinc-200 px-4 py-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <p className="text-xs text-zinc-500">
        Showing {start.toLocaleString()}–{end.toLocaleString()} of{" "}
        {total.toLocaleString()} requests
      </p>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1 || disabled}
          className="flex h-9 items-center gap-1 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-35 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
        >
          <ChevronLeft size={15} />
          Previous
        </button>

        <span className="min-w-20 text-center text-xs tabular-nums text-zinc-500">
          Page {page} of {totalPages}
        </span>

        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages || disabled || totalPages === 0}
          className="flex h-9 items-center gap-1 rounded-lg border border-zinc-200 px-3 text-xs font-medium text-zinc-600 transition hover:bg-zinc-50 disabled:opacity-35 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
        >
          Next
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
}