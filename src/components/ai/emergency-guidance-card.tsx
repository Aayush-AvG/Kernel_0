"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Clock3, Compass, ShieldAlert, RefreshCw } from "lucide-react";

type GuidanceDestination = {
  id: string;
  name: string;
  facilityType: string;
  distanceLabel: string;
  routeVerified: boolean;
  availablePlaces: number;
};

export type EmergencyGuidance = {
  headline: string;
  movement: string;
  recommendedDestinationId: string | null;
  reason: string;
  immediateActions: string[];
  warnings: string[];
  confidence: "LOW" | "MEDIUM" | "HIGH";
  destination: GuidanceDestination | null;
  generatedAt: string;
  model: string;
};

function movementLabel(value: string) {
  const labels: Record<string, string> = {
    USE_ASSIGNED_SHELTER: "Follow assigned shelter route",
    CONSIDER_VERIFIED_SHELTER: "Consider verified nearby facility",
    MOVE_TO_HIGHER_GROUND: "Move to higher ground",
    MOVE_TO_UPPER_FLOOR: "Move to a higher floor",
    DROP_COVER_HOLD: "Drop, cover and hold on",
    MOVE_AWAY_FROM_HAZARD: "Move away from the hazard",
    SHELTER_IN_PLACE: "Shelter in a protected area",
    FOLLOW_AUTHORITIES: "Follow emergency-service instructions",
  };
  return labels[value] ?? "Follow emergency-service instructions";
}

export function EmergencyGuidanceCard({ guidance }: { guidance: EmergencyGuidance }) {
  return (
    <section className="rounded-xl border border-(--line-strong) bg-(--surface) p-4 sm:p-5" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-(--line) bg-(--surface-subtle) text-(--ink)">
            <Compass size={18} />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-(--text-muted)">Gemini emergency guidance</p>
            <h2 className="mt-1 text-base font-semibold text-(--ink)">{guidance.headline}</h2>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-(--line) px-2.5 py-1 text-[11px] font-medium text-(--text-muted)">
          <CheckCircle2 size={12} /> {guidance.confidence.toLowerCase()} confidence
        </span>
      </div>

      <div className="mt-4 rounded-lg border border-(--line) bg-(--surface-subtle) p-3">
        <p className="text-[11px] font-semibold uppercase tracking-wide text-(--text-muted)">Immediate movement</p>
        <p className="mt-1 text-sm font-semibold text-(--ink)">{movementLabel(guidance.movement)}</p>
        <p className="mt-1 text-sm leading-6 text-(--ink-soft)">{guidance.reason}</p>
        {guidance.destination && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-(--line) pt-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-(--ink)">{guidance.destination.name}</p>
              <p className="mt-0.5 text-xs text-(--text-muted)">{guidance.destination.facilityType} · {guidance.destination.distanceLabel}</p>
              <p className="mt-1 text-xs text-(--text-muted)">
                {guidance.destination.routeVerified
                  ? "Active road-network assignment"
                  : "Operator-verified site; route not validated"}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-medium text-(--ink-soft)">
              {guidance.destination.routeVerified ? "Assigned route" : "Confirm route"} <ArrowUpRight size={13} />
            </span>
          </div>
        )}
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <p className="text-xs font-semibold text-(--ink)">Do this now</p>
          <ol className="mt-2 space-y-2">
            {guidance.immediateActions.map((action, index) => (
              <li key={`${index}-${action}`} className="flex gap-2 text-sm leading-5 text-(--ink-soft)">
                <span className="mt-0.5 shrink-0 text-xs font-semibold text-(--text-muted)">{index + 1}.</span>
                <span>{action}</span>
              </li>
            ))}
          </ol>
        </div>
        {guidance.warnings.length > 0 && (
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-(--ink)"><AlertTriangle size={13} /> Avoid these risks</p>
            <ul className="mt-2 space-y-2">
              {guidance.warnings.map((warning) => (
                <li key={warning} className="text-sm leading-5 text-(--ink-soft)">{warning}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <p className="mt-4 border-t border-(--line) pt-3 text-xs leading-5 text-(--text-muted)">
        This is AI-assisted guidance, not a confirmed all-clear. Reassess conditions continuously and follow instructions from local emergency responders. A mapped location is not a verified shelter unless explicitly marked above.
      </p>
    </section>
  );
}


export function EmergencyGuidancePanel({ incidentId }: { incidentId: string }) {
  const [status, setStatus] = useState<"GENERATING" | "READY" | "UNAVAILABLE">("GENERATING");
  const [guidance, setGuidance] = useState<EmergencyGuidance | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function generate() {
      setStatus("GENERATING");
      setErrorMessage("");

      try {
        // Reuse previously generated guidance when it exists.
        try {
          const existingResponse = await fetch(
            `/api/incidents/${incidentId}/safety-guidance`,
            { cache: "no-store" },
          );

          if (existingResponse.ok) {
            const existing = await existingResponse.json();

            if (existing.status === "READY" && existing.guidance) {
              if (!cancelled) {
                setGuidance(existing.guidance);
                setStatus("READY");
              }
              return;
            }
          }
        } catch {
          // Attempt generation directly. The POST response provides
          // the actionable error if generation or persistence fails.
        }

        const response = await fetch(
          `/api/incidents/${incidentId}/safety-guidance`,
          {
            method: "POST",
            headers: { Accept: "application/json" },
            cache: "no-store",
          },
        );

        const result = await response.json();

        if (!response.ok || result.status !== "READY" || !result.guidance) {
          throw new Error(
            result.error ||
            result.failureReason ||
            `Guidance generation failed (HTTP ${response.status}).`,
          );
        }

        if (!cancelled) {
          setGuidance(result.guidance);
          setStatus("READY");
        }
      } catch (error) {
        if (!cancelled) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unknown guidance-generation error.",
          );
          setStatus("UNAVAILABLE");
        }
      }
    }

    void generate();

    return () => {
      cancelled = true;
    };
  }, [incidentId, retryCount]);

  if (status === "READY" && guidance) {
    return <EmergencyGuidanceCard guidance={guidance} />;
  }

  if (status === "UNAVAILABLE") {
    return (
      <section
        className="rounded-xl border border-(--line) bg-(--surface) p-4"
        role="alert"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert
            size={18}
            className="mt-0.5 shrink-0 text-(--ink)"
          />

          <div className="min-w-0 flex-1">
            <p className="font-semibold text-(--ink)">
              Gemini guidance generation failed
            </p>

            <p className="mt-1 wrap-break-word text-sm leading-5 text-(--text-muted)">
              {errorMessage}
            </p>

            <button
              type="button"
              onClick={() => setRetryCount((count) => count + 1)}
              className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg border border-(--line-strong) px-3 text-sm font-medium text-(--ink) transition hover:bg-(--surface-subtle) focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <RefreshCw size={15} />
              Retry Gemini guidance
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      className="flex items-center gap-3 rounded-xl border border-(--line) bg-(--surface) p-4 text-sm text-(--text-muted)"
      role="status"
      aria-live="polite"
    >
      <Clock3 size={16} className="shrink-0 animate-pulse" />
      Generating immediate safety guidance with Gemini…
    </section>
  );
}

