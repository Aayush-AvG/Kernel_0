"use client";

import { useCallback, useEffect, useState } from "react";
import PageHeader from "@/components/ui/page-header";
import {
  Activity,
  RefreshCw,
  Clock3,
  AlertCircle,
  ClipboardList,
  ShieldCheck,
  MapPin,
  Users,
  CircleDot,
  Route,
} from "lucide-react";

type ActivityEvent = {
  id: string;
  action: string;
  summary: string;
  metadata: unknown;
  createdAt: string;
};

type ActivityResponse = {
  incident: {
    id: string;
    title: string;
  } | null;
  events: ActivityEvent[];
};

const actionConfig: Record<
  string,
  { label: string; icon: typeof Activity }
> = {
  EVACUATION_COMPLETED: {
    label: "Evacuation completed",
    icon: ShieldCheck,
  },
  SHELTER_CREATED: {
    label: "Shelter registered",
    icon: MapPin,
  },
  SHELTER_UPDATED: {
    label: "Shelter updated",
    icon: MapPin,
  },
  SHELTER_DELETED: {
    label: "Shelter removed",
    icon: MapPin,
  },
  EVACUATION_RECOMPUTED: {
    label: "Allocation recalculated",
    icon: Users,
  },
  INCIDENT_CREATED: {
    label: "Incident created",
    icon: AlertCircle,
  },
  INCIDENT_UPDATED: {
    label: "Incident updated",
    icon: ClipboardList,
  },
  ROAD_ADDED: {
    label: "Road segment added",
    icon: Route,
  },
  ROAD_UPDATED: {
    label: "Road details updated",
    icon: Route,
  },
  ROAD_CLOSED: {
    label: "Road segment closed",
    icon: AlertCircle,
  },
  ROAD_REOPENED: {
    label: "Road segment reopened",
    icon: Route,
  },
  ROAD_REMOVED: {
    label: "Road segment removed",
    icon: Route,
  },
  EVACUATION_REQUEST_CREATED_FROM_REPORT: {
    label: "Request created from field report",
    icon: Users,
  },
  EVACUATION_REQUEST_CREATED: {
    label: "Evacuation request created",
    icon: Users,
  },
};

function getAction(action: string) {
  return (
    actionConfig[action] ?? {
      label: action
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/\b\w/g, (letter) => letter.toUpperCase()),
      icon: CircleDot,
    }
  );
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Unknown date";

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function relativeTime(value: string, now: number | null) {
  const date = new Date(value);
  const timestamp = date.getTime();

  if (Number.isNaN(timestamp)) return "Unknown time";
  if (now === null) return formatDate(value);

  const seconds = Math.floor((now - timestamp) / 1000);

  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;

  return `${Math.floor(seconds / 86400)}d ago`;
}

export default function ActivityFeed({ incidentId }: { incidentId: string }) {
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [incidentName, setIncidentName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("ALL");
  const [clockNow, setClockNow] = useState<number | null>(null);

  const loadActivity = useCallback(async () => {
    try {
      setError("");

      const response = await fetch(`/api/activity?incidentId=${encodeURIComponent(incidentId)}&limit=100`, {
        cache: "no-store",
      });

      const data: ActivityResponse & { error?: string } =
        await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load activity.");
      }

      setEvents(data.events ?? []);
      setIncidentName(data.incident?.title ?? "");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load activity.",
      );
    } finally {
      setLoading(false);
    }
  }, [incidentId]);

  useEffect(() => {
    setClockNow(Date.now());
    loadActivity();

    const interval = setInterval(() => {
      setClockNow(Date.now());
      loadActivity();
    }, 30000);
    return () => clearInterval(interval);
  }, [loadActivity]);

  const categories = [
    "ALL",
    ...Array.from(
      new Set(events.map((event) => event.action)),
    ),
  ];

  const filteredEvents =
    filter === "ALL"
      ? events
      : events.filter((event) => event.action === filter);

  return (
    <section className="space-y-6">
      <PageHeader
        title="Activity log"
        description={incidentName ? `Recorded operational changes for ${incidentName}.` : "Recorded operational changes and system events."}
        actions={<button type="button" onClick={() => void loadActivity()} disabled={loading} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-(--line) px-3 text-[12px] text-(--ink-soft) transition hover:bg-(--surface-subtle) disabled:opacity-50"><RefreshCw size={15}/>Refresh</button>}
      />

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          <AlertCircle size={17} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
            Recorded events
          </p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {filteredEvents.length} of {events.length} events
          </p>
        </div>

        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="max-w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-700 outline-none focus:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
        >
          <option value="ALL">All activity</option>
          {categories.slice(1).map((category) => (
            <option key={category} value={category}>
              {getAction(category).label}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="rounded-xl border border-zinc-200 p-10 text-center text-sm text-zinc-500 dark:border-zinc-800">
          Loading activity records...
        </div>
      ) : filteredEvents.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 px-6 py-12 text-center dark:border-zinc-700">
          <Activity className="mx-auto text-zinc-400" size={26} />
          <h3 className="mt-3 font-medium text-zinc-900 dark:text-zinc-100">
            No activity recorded
          </h3>
          <p className="mt-1 text-sm text-zinc-500">
            System events will appear here as operations take place.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredEvents.map((event) => {
              const config = getAction(event.action);
              const Icon = config.icon;

              return (
                <article
                  key={event.id}
                  className="flex gap-4 px-5 py-4 transition hover:bg-zinc-50/70 dark:hover:bg-zinc-900/60"
                >
                  <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                    <Icon size={17} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {config.label}
                      </h3>
                      <span className="text-xs text-zinc-400">
                        {relativeTime(event.createdAt, clockNow)}
                      </span>
                    </div>

                    <p className="mt-1 text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                      {event.summary}
                    </p>

                    <p className="mt-2 flex items-center gap-1.5 text-xs text-zinc-400">
                      <Clock3 size={12} />
                      {formatDate(event.createdAt)}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      <p className="text-xs text-zinc-400">
        Activity refreshes automatically every 30 seconds. Records are shown
        newest first.
      </p>
    </section>
  );
}