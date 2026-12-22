
"use client";

import { useState } from "react";
import Link from "next/link";
import PageHeader from "@/components/ui/page-header";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";

import { useOperationalSummary } from "./use-operational-summary";

function StatusPill({
  label,
  tone,
  icon: Icon,
  spinning = false,
}: {
  label: string;
  tone: string;
  icon: LucideIcon;
  spinning?: boolean;
}) {
  const reduceMotion = Boolean(useReducedMotion());

  return (
    <span
      className={`k0-state-indicator is-${tone}`}
      role="status"
      aria-live="polite"
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={label}
          className="k0-state-indicator-icon"
          initial={
            reduceMotion
              ? false
              : { opacity: 0, scale: 0.76, y: 2 }
          }
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
          }}
          exit={
            reduceMotion
              ? undefined
              : {
                  opacity: 0,
                  scale: 0.84,
                  y: -2,
                }
          }
          transition={{
            duration: reduceMotion ? 0 : 0.16,
          }}
        >
          <Icon
            size={14}
            className={spinning ? "k0-spin" : ""}
            aria-hidden="true"
          />
        </motion.span>
      </AnimatePresence>

      <span>{label}</span>
    </span>
  );
}

function IncidentStatusIndicator({
  status,
  refreshing,
  error,
}: {
  status: string;
  refreshing: boolean;
  error: string | null;
}) {
  if (refreshing) {
    return (
      <StatusPill
        label="SYNCING"
        tone="syncing"
        icon={LoaderCircle}
        spinning
      />
    );
  }

  if (error) {
    return (
      <StatusPill
        label="UPDATE FAILED"
        tone="error"
        icon={AlertCircle}
      />
    );
  }

  switch (status) {
    case "ACTIVE":
      return (
        <StatusPill
          label="ACTIVE"
          tone="active"
          icon={CheckCircle2}
        />
      );

    case "CONTAINED":
      return (
        <StatusPill
          label="CONTAINED"
          tone="contained"
          icon={ShieldCheck}
        />
      );

    case "RESOLVED":
      return (
        <StatusPill
          label="RESOLVED"
          tone="resolved"
          icon={CheckCircle2}
        />
      );

    default:
      return (
        <StatusPill
          label="STATUS UNAVAILABLE"
          tone="neutral"
          icon={Activity}
        />
      );
  }
}

function GeographyStatus({
  status,
}: {
  status: string;
}) {
  switch (status) {
    case "RUNNING":
      return (
        <StatusPill
          label="DISCOVERING"
          tone="syncing"
          icon={LoaderCircle}
          spinning
        />
      );

    case "READY":
      return (
        <StatusPill
          label="READY"
          tone="active"
          icon={CheckCircle2}
        />
      );

    case "DEGRADED":
      return (
        <StatusPill
          label="PARTIAL COVERAGE"
          tone="contained"
          icon={AlertTriangle}
        />
      );

    case "FAILED":
      return (
        <StatusPill
          label="FAILED"
          tone="error"
          icon={AlertCircle}
        />
      );

    case "PENDING":
      return (
        <StatusPill
          label="QUEUED"
          tone="neutral"
          icon={Clock3}
        />
      );

    default:
      return (
        <StatusPill
          label={status}
          tone="neutral"
          icon={Activity}
        />
      );
  }
}

function Metric({
  label,
  value,
  detail,
  icon: Icon,
}: {
  label: string;
  value: number;
  detail: string;
  icon: LucideIcon;
}) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="rounded-xl border border-stone-200/80 bg-[#fffefa] p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-stone-500 dark:text-zinc-400">
          {label}
        </span>

        <Icon
          size={18}
          strokeWidth={1.6}
          className="text-stone-400 dark:text-zinc-500"
        />
      </div>

      <strong className="mt-5 block text-3xl font-semibold tracking-tight tabular-nums text-stone-900! dark:text-zinc-100!">
        {value.toLocaleString("en-US")}
      </strong>

      <p className="mt-2 text-xs text-stone-500 dark:text-zinc-400">
        {detail}
      </p>
    </motion.article>
  );
}

function SummaryRow({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-stone-100 py-3 last:border-0 dark:border-zinc-800">
      <span className="text-sm text-stone-600 dark:text-zinc-400">
        {label}
      </span>

      <strong className="text-sm font-semibold tabular-nums text-stone-900! dark:text-zinc-100!">
        {value.toLocaleString("en-US")}
      </strong>
    </div>
  );
}

type OperationalOverviewProps = {
  incidentId: string;
};

export default function OperationalOverview({
  incidentId,
}: OperationalOverviewProps) {
  const [geographyBusy, setGeographyBusy] = useState(false);
  const [geographyMessage, setGeographyMessage] = useState("");

  const {
    data,
    loading,
    refreshing,
    error,
    refresh,
  } = useOperationalSummary(incidentId);

  const panel =
    "rounded-xl border border-stone-200/80 bg-[#fffefa] p-6 shadow-sm dark:border-zinc-700 dark:bg-zinc-900";

  if (loading && !data) {
    return (
      <div
        className="mx-auto max-w-7xl p-6 sm:p-8"
        aria-live="polite"
        aria-busy="true"
      >
        <div className="space-y-5">
          <div className="h-8 w-64 rounded-lg bg-stone-200 dark:bg-zinc-800" />

          <div className="h-4 w-96 max-w-full rounded-lg bg-stone-200 dark:bg-zinc-800" />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-36 rounded-xl bg-stone-200 dark:bg-zinc-800"
              />
            ))}
          </div>

          <div className="h-64 rounded-xl bg-stone-200 dark:bg-zinc-800" />
        </div>

        <div className="mt-5 flex items-center gap-2 text-sm text-stone-500 dark:text-zinc-400">
          <LoaderCircle
            size={15}
            className="k0-spin"
          />
          Loading operational data
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-7xl p-6 sm:p-8">
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 dark:border-red-900 dark:bg-red-950/30">
          <div className="flex items-center gap-3">
            <AlertTriangle
              size={20}
              className="text-red-700 dark:text-red-400"
            />

            <h2 className="font-semibold text-red-900 dark:text-red-200">
              Operational data unavailable
            </h2>
          </div>

          <p className="mt-2 text-sm text-red-800 dark:text-red-300">
            {error}
          </p>

          <button
            type="button"
            onClick={() => void refresh()}
            className="mt-4 rounded-full border border-red-300 px-4 py-2 text-sm font-medium text-red-900 transition hover:bg-red-100 dark:border-red-800 dark:text-red-200 dark:hover:bg-red-950"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const incident = data.incident;

  async function retryGeography() {
    if (geographyBusy) return;

    setGeographyBusy(true);
    setGeographyMessage("");

    try {
      const response = await fetch(
        `/api/incidents/${incidentId}/geography`,
        { method: "POST" },
      );

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error ||
            "Unable to retry geographic discovery.",
        );
      }

      setGeographyMessage(
        result.message ||
          "Geographic discovery queued.",
      );

      await refresh();
    } catch (err) {
      setGeographyMessage(
        err instanceof Error
          ? err.message
          : "Unable to retry geographic discovery.",
      );
    } finally {
      setGeographyBusy(false);
    }
  }

  const geographyLabel = (status: string) =>
    ({
      PENDING: "Queued",
      RUNNING: "Discovering",
      READY: "Ready",
      DEGRADED: "Partial coverage",
      FAILED: "Needs retry",
    })[status] ?? status;

  return (
    <section className="mx-auto max-w-7xl space-y-7 px-5 py-7 sm:px-8 sm:py-9">
      <PageHeader
        title={incident?.title ?? "Incident overview"}
        description={incident
          ? "Operational status, evacuation demand and response activity for this incident."
          : "No active incident is currently registered in the system."}
        actions={
          <>
            {incident && <Link href={`/evacuation?incidentId=${encodeURIComponent(incidentId)}`} className="inline-flex min-h-11 items-center rounded-md border border-(--line) bg-(--surface) px-4 text-[12px] font-semibold text-(--ink-soft) transition hover:bg-(--surface-subtle)">Evacuation queue</Link>}
            {incident && <IncidentStatusIndicator status={incident.status} refreshing={refreshing} error={error} />}
            <button type="button" onClick={() => void refresh()} disabled={refreshing} aria-label="Refresh operational data" title="Refresh operational data" className="grid min-h-11 min-w-11 place-items-center rounded-md border border-(--line) bg-(--surface) text-(--ink-soft) transition hover:bg-(--surface-subtle) disabled:opacity-50"><RefreshCw size={16} className={refreshing ? "k0-spin" : ""}/></button>
          </>
        }
      />

      {error && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
          role="status"
          aria-live="polite"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={15} />
            Refresh failed. Showing the last successfully retrieved data.
          </span>

          <button
            type="button"
            onClick={() => void refresh()}
            className="font-semibold underline underline-offset-4"
          >
            Retry
          </button>
        </div>
      )}

      {incident && (
        <section className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          <article className={panel}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-stone-500">
                  Geographic intelligence
                </p>

                <h2 className="mt-1 text-base font-semibold text-stone-900! dark:text-zinc-100!">
                  Road network
                </h2>

                <p className="mt-1 text-xs text-stone-500 dark:text-zinc-400">
                  {geographyLabel(incident.roadNetworkStatus)}
                </p>
              </div>

              <GeographyStatus
                status={incident.roadNetworkStatus}
              />
            </div>

            {incident.roadNetworkError && (
              <p className="mt-3 text-xs text-red-600 dark:text-red-300">
                Road coverage needs attention. Retry network discovery before relying on route plans.
              </p>
            )}
          </article>

          <article className={panel}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-stone-500">
                  Geographic intelligence
                </p>

                <h2 className="mt-1 text-base font-semibold text-stone-900! dark:text-zinc-100!">
                  Facility discovery
                </h2>

                <p className="mt-1 text-xs text-stone-500 dark:text-zinc-400">
                  {geographyLabel(
                    incident.facilityDiscoveryStatus,
                  )}
                </p>
              </div>

              <GeographyStatus
                status={incident.facilityDiscoveryStatus}
              />
            </div>

            {incident.facilityDiscoveryError && (
              <p className="mt-3 text-xs text-red-600 dark:text-red-300">
                Facility coverage needs attention. Review mapped locations and verify candidate sites before assigning evacuees.
              </p>
            )}
          </article>

          {(
            incident.roadNetworkStatus === "FAILED" ||
            incident.facilityDiscoveryStatus === "FAILED" ||
            incident.roadNetworkStatus === "DEGRADED" ||
            incident.facilityDiscoveryStatus === "DEGRADED"
          ) && (
            <div className="lg:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3 dark:border-zinc-700 dark:bg-zinc-900">
              <p className="text-xs text-stone-600 dark:text-zinc-300">
                Coverage is partial or unavailable. Existing cached data remains usable where available.
              </p>

              <button
                type="button"
                onClick={() => void retryGeography()}
                disabled={
                  geographyBusy ||
                  incident.roadNetworkStatus === "RUNNING" ||
                  incident.facilityDiscoveryStatus === "RUNNING"
                }
                className="k0-button k0-button-secondary"
              >
                {geographyBusy ? (
                  <LoaderCircle
                    size={14}
                    className="k0-spin"
                  />
                ) : (
                  <RefreshCw size={14} />
                )}

                {geographyBusy
                  ? "Queueing…"
                  : "Retry discovery"}
              </button>
            </div>
          )}

          {geographyMessage && (
            <p
              className="lg:col-span-2 text-xs text-stone-500"
              role="status"
              aria-live="polite"
            >
              {geographyMessage}
            </p>
          )}
        </section>
      )}

      {!incident ? (
        <section className={panel}>
          <ShieldCheck
            size={24}
            className="text-stone-500 dark:text-zinc-400"
          />

          <h2 className="mt-4 text-lg font-semibold text-stone-900! dark:text-zinc-100!">
            System standing by
          </h2>

          <p className="mt-2 text-sm text-stone-500 dark:text-zinc-400">
            Operational metrics will appear when an active incident is registered.
          </p>
        </section>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Metric
              label="People awaiting evacuation"
              value={data.evacuation.peopleAwaiting}
              detail={`${data.evacuation.pendingRequests} pending requests`}
              icon={Users}
            />

            <Metric
              label="Active assignments"
              value={data.evacuation.assignedRequests}
              detail={`${data.evacuation.peopleAssigned.toLocaleString("en-US")} people assigned`}
              icon={ArrowUpRight}
            />

            <Metric
              label="Available shelter capacity"
              value={data.shelters.available}
              detail={`${data.shelters.occupied.toLocaleString("en-US")} occupied of ${data.shelters.capacity.toLocaleString("en-US")}`}
              icon={ShieldCheck}
            />

            <Metric
              label="Closed roads"
              value={data.network.closedRoads}
              detail={`${data.network.totalRoads.toLocaleString("en-US")} mapped road connections`}
              icon={MapPin}
            />
          </section>

          <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <article className={panel}>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-stone-500">
                    Evacuation operations
                  </p>

                  <h2 className="mt-1 text-lg font-semibold text-stone-900! dark:text-zinc-100!">
                    Request summary
                  </h2>
                </div>

                <Activity
                  size={19}
                  className="text-stone-400"
                />
              </div>

              <SummaryRow
                label="Total requests"
                value={data.evacuation.totalRequests}
              />

              <SummaryRow
                label="Pending"
                value={data.evacuation.pendingRequests}
              />

              <SummaryRow
                label="Assigned"
                value={data.evacuation.assignedRequests}
              />

              <SummaryRow
                label="Evacuated"
                value={data.evacuation.evacuatedRequests}
              />

              <SummaryRow
                label="Cancelled"
                value={data.evacuation.cancelledRequests}
              />
            </article>

            <article className={panel}>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-stone-500">
                    Incident reporting
                  </p>

                  <h2 className="mt-1 text-lg font-semibold text-stone-900! dark:text-zinc-100!">
                    Reports overview
                  </h2>
                </div>

                <AlertTriangle
                  size={19}
                  className="text-stone-400"
                />
              </div>

              <SummaryRow
                label="Total reports"
                value={data.reports.total}
              />

              <SummaryRow
                label="Awaiting review"
                value={data.reports.awaitingReview}
              />
            </article>
          </section>

          <section className={panel}>
            <div className="mb-5 flex items-center justify-between">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.15em] text-stone-500">
                  System activity
                </p>

                <h2 className="mt-1 text-lg font-semibold text-stone-900! dark:text-zinc-100!">
                  Recent operational events
                </h2>
              </div>

              <Clock3
                size={19}
                className="text-stone-400"
              />
            </div>

            {data.activity.length ? (
              <div className="divide-y divide-stone-100 dark:divide-zinc-800">
                {data.activity.map((event) => (
                  <article
                    key={event.id}
                    className="flex flex-col justify-between gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start"
                  >
                    <div>
                      <h3 className="text-sm font-medium text-stone-800! dark:text-zinc-200!">
                        {event.action.replaceAll("_", " ")}
                      </h3>

                      <p className="mt-1 text-sm leading-6 text-stone-500 dark:text-zinc-400">
                        {event.summary}
                      </p>
                    </div>

                    <time
                      dateTime={event.createdAt}
                      className="shrink-0 text-xs text-stone-400 dark:text-zinc-500"
                    >
                      {new Date(
                        event.createdAt,
                      ).toLocaleString("en-US")}
                    </time>
                  </article>
                ))}
              </div>
            ) : (
              <p className="py-5 text-sm text-stone-500 dark:text-zinc-400">
                No recorded activity for this incident yet.
              </p>
            )}
          </section>
        </>
      )}

      <footer className="flex flex-col justify-between gap-2 border-t border-stone-200 pt-4 text-xs text-stone-400 dark:border-zinc-800 dark:text-zinc-500 sm:flex-row">
        <span>
          Kernel0 · Emergency response operations
        </span>

        <span>
          Last updated{" "}
          {new Date(data.lastUpdated).toLocaleTimeString()}
          {" · "}
          {refreshing
            ? "Refreshing…"
            : "60-second refresh interval"}
        </span>
      </footer>
    </section>
  );
}
