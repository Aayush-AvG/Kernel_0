
"use client";

import { useState } from "react";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from "motion/react";
import {
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";

type PlanResult = {
  allocationCount: number;
  assignedRequests: number;
  unassignedRequests: number;
  peopleAssigned: number;
  peopleUnassigned: number;
  reroutedRequests: number;
  releasedAssignments: number;
  releasedPeople: number;
  requestsConsidered: number;
};

type Props = {
  incidentId: string;
  onComplete?: () => void;
};

export default function PlanRecalculationControl({
  incidentId,
  onComplete,
}: Props) {
  const reduceMotion = Boolean(useReducedMotion());

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [error, setError] = useState("");

  async function recalculate() {
    if (running) return;

    setRunning(true);
    setError("");
    setResult(null);

    try {
      const response = await fetch(
        `/api/incidents/${encodeURIComponent(incidentId)}/plan`,
        {
          method: "POST",
          cache: "no-store",
        },
      );

      const payload = await response
        .json()
        .catch(() => null);

      if (!response.ok) {
        throw new Error(
          payload?.error ||
            `Unable to recalculate the plan (${response.status}).`,
        );
      }

      if (!payload?.success) {
        throw new Error(
          "The server did not confirm plan recalculation.",
        );
      }

      setResult({
        allocationCount:
          payload.allocationCount ??
          payload.allocations?.length ??
          0,

        assignedRequests:
          payload.assignedRequests ?? 0,

        unassignedRequests:
          payload.unassignedRequests ??
          payload.unassigned?.length ??
          0,

        peopleAssigned:
          payload.peopleAssigned ?? 0,

        peopleUnassigned:
          payload.peopleUnassigned ?? 0,

        reroutedRequests:
          payload.reroutedRequests ?? 0,

        releasedAssignments:
          payload.releasedAssignments ?? 0,

        releasedPeople:
          payload.releasedPeople ?? 0,

        requestsConsidered:
          payload.requestsConsidered ?? 0,
      });

      onComplete?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to recalculate the evacuation plan.",
      );
    } finally {
      setRunning(false);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950 sm:p-5">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Evacuation plan
          </h2>

          <p className="mt-1 max-w-3xl text-xs leading-5 text-zinc-500 dark:text-zinc-400">
            Recalculate assignments against current requests,
            verified shelter capacity and open roads.
            Completed evacuations remain occupied and are not reassigned.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void recalculate()}
          disabled={running}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-zinc-900 px-4 text-xs font-semibold text-white transition hover:bg-zinc-700 disabled:cursor-wait disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
        >
          {running ? (
            <LoaderCircle
              size={15}
              className="animate-spin"
            />
          ) : (
            <RefreshCw size={15} />
          )}

          {running
            ? "Recalculating plan…"
            : "Recalculate plan"}
        </button>
      </div>

      <AnimatePresence initial={false} mode="wait">
        {error && (
          <motion.div
            key="error"
            initial={
              reduceMotion
                ? false
                : { opacity: 0, y: 5 }
            }
            animate={{
              opacity: 1,
              y: 0,
            }}
            exit={
              reduceMotion
                ? undefined
                : { opacity: 0, y: -4 }
            }
            transition={{
              duration: reduceMotion ? 0 : 0.16,
            }}
            className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-xs leading-5 text-red-800 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
            role="alert"
          >
            <AlertCircle
              size={15}
              className="mt-0.5 shrink-0"
            />

            <span>{error}</span>
          </motion.div>
        )}

        {result && (
          <motion.div
            key="success"
            initial={
              reduceMotion
                ? false
                : { opacity: 0, y: 5 }
            }
            animate={{
              opacity: 1,
              y: 0,
            }}
            exit={
              reduceMotion
                ? undefined
                : { opacity: 0, y: -4 }
            }
            transition={{
              duration: reduceMotion ? 0 : 0.18,
            }}
            className="mt-4 border-t border-zinc-100 pt-4 dark:border-zinc-800"
            role="status"
            aria-live="polite"
          >
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 size={15} />
              Plan recalculated successfully
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <ResultMetric
                label="Requests assigned"
                value={result.assignedRequests}
              />

              <ResultMetric
                label="People placed"
                value={result.peopleAssigned}
              />

              <ResultMetric
                label="Requests unassigned"
                value={result.unassignedRequests}
              />

              <ResultMetric
                label="People unassigned"
                value={result.peopleUnassigned}
              />
            </div>

            <p className="mt-3 text-[11px] leading-5 text-zinc-500 dark:text-zinc-400">
              {result.allocationCount} allocations created ·{" "}
              {result.reroutedRequests} existing requests rerouted ·{" "}
              {result.releasedPeople.toLocaleString("en-US")} previously allocated people released before replanning.
            </p>

            {result.unassignedRequests > 0 && (
              <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                {result.unassignedRequests} request(s) still need a reachable verified shelter with sufficient capacity.
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

function ResultMetric({
  label,
  value,
}: {
  label: string;
  value: number;
}) {
  return (
    <div className="rounded-xl bg-zinc-50 px-3 py-3 dark:bg-zinc-900">
      <div className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
        {label}
      </div>

      <div className="mt-1 text-xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
        {value.toLocaleString("en-US")}
      </div>
    </div>
  );
}
