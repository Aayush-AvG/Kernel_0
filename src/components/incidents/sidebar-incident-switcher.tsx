
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  LoaderCircle,
  Plus,
} from "lucide-react";

type IncidentStatus = "ACTIVE" | "CONTAINED" | "RESOLVED";

type IncidentSummary = {
  id: string;
  title: string;
  status: IncidentStatus;
  severity: number;
  city: string | null;
  region: string | null;
  countryName: string | null;
  updatedAt: string;
};

type SyncState = "syncing" | "synced" | "error";

function hrefForIncident(id: string) {
  return `/incidents/${encodeURIComponent(id)}`;
}

function locationLabel(incident: IncidentSummary) {
  return (
    [
      incident.city,
      incident.region,
      incident.countryName,
    ]
      .filter(Boolean)
      .join(", ") || "Location not supplied"
  );
}

function SpringTransition(reduceMotion: boolean) {
  return reduceMotion
    ? { duration: 0 }
    : {
        type: "spring" as const,
        stiffness: 360,
        damping: 34,
        mass: 0.9,
      };
}

export default function SidebarIncidentSwitcher({
  incidentId,
  onNavigate,
}: {
  incidentId?: string | null;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const reduceMotion = Boolean(useReducedMotion());

  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [syncState, setSyncState] = useState<SyncState>("syncing");

  const isRegister = pathname === "/incidents/new";

  const loadIncidents = useCallback(async (quiet = false) => {
    if (!quiet) {
      setLoading(true);
    }

    setSyncState("syncing");
    setError("");

    try {
      const response = await fetch("/api/incidents", {
        cache: "no-store",
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result?.error || "Could not load incidents.",
        );
      }

      setIncidents(
        Array.isArray(result.incidents)
          ? result.incidents
          : [],
      );

      setSyncState("synced");
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Could not load incidents.";

      setError(message);
      setSyncState("error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIncidents();
  }, [loadIncidents]);

  useEffect(() => {
    const refresh = () => {
      void loadIncidents(true);
    };

    window.addEventListener(
      "kernel0:incidents-updated",
      refresh,
    );

    window.addEventListener("focus", refresh);

    return () => {
      window.removeEventListener(
        "kernel0:incidents-updated",
        refresh,
      );

      window.removeEventListener("focus", refresh);
    };
  }, [loadIncidents]);

  const visible = incidents;
  const incidentCount = incidents.length;

  return (
    <section
      className="k-incident-switcher"
      aria-label="Incident register"
    >
      <div className="k-switcher-heading">
        <div>
          <span className="k-overline">
            COMMAND REGISTER
          </span>

          <strong>
            Incidents <span>{incidentCount}</span>
          </strong>
        </div>

        <Link
          href="/incidents/new"
          className="k-switcher-add"
          onClick={onNavigate}
          aria-label="Register new incident"
          title="Register new incident"
        >
          <Plus size={17} />
        </Link>
      </div>

      <div
        className="k-switcher-tabs"
        role="group"
        aria-label="Incident register views"
      >
        <Link
          href="/"
          onClick={onNavigate}
          className={`k-switcher-tab ${
            !isRegister ? "is-active" : ""
          }`}
          aria-current={!isRegister ? "page" : undefined}
        >
          {!isRegister && (
            <motion.span
              layoutId="k-switcher-tab"
              className="k-switcher-tab-pill"
              transition={SpringTransition(reduceMotion)}
              aria-hidden="true"
            />
          )}

          <span>Registry</span>
        </Link>

        <Link
          href="/incidents/new"
          onClick={onNavigate}
          className={`k-switcher-tab ${
            isRegister ? "is-active" : ""
          }`}
          aria-current={isRegister ? "page" : undefined}
        >
          {isRegister && (
            <motion.span
              layoutId="k-switcher-tab"
              className="k-switcher-tab-pill"
              transition={SpringTransition(reduceMotion)}
              aria-hidden="true"
            />
          )}

          <span>New incident</span>
        </Link>
      </div>

      <p className="k-switcher-list-context">Recent incidents</p>

      <div
        className="k-switcher-list"
        aria-live="polite"
        aria-busy={syncState === "syncing"}
      >
        {loading ? (
          <div className="k-switcher-state">
            <LoaderCircle
              size={15}
              className="k-switcher-loader"
              aria-hidden="true"
            />
            <span>Loading incidents</span>
          </div>
        ) : error && incidents.length === 0 ? (
          <div className="k-switcher-state is-error">
            <AlertCircle size={15} aria-hidden="true" />
            <span>{error}</span>

            <button
              type="button"
              onClick={() => void loadIncidents()}
            >
              Retry
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="k-switcher-state">
            No incidents registered yet.
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {visible.slice(0, 6).map((incident) => {
              const incidentHref = hrefForIncident(
                incident.id,
              );

              const selected =
                incidentId === incident.id ||
                pathname === incidentHref ||
                pathname.startsWith(
                  `${incidentHref}/`,
                );

              return (
                <motion.div
                  key={incident.id}
                  layout
                  initial={
                    reduceMotion
                      ? false
                      : { opacity: 0, y: 4 }
                  }
                  animate={{
                    opacity: 1,
                    y: 0,
                  }}
                  exit={
                    reduceMotion
                      ? undefined
                      : {
                          opacity: 0,
                          height: 0,
                        }
                  }
                  transition={SpringTransition(reduceMotion)}
                >
                  <Link
                    href={incidentHref}
                    onClick={onNavigate}
                    className={`k-switcher-incident ${
                      selected ? "is-selected" : ""
                    }`}
                    aria-current={
                      selected ? "page" : undefined
                    }
                  >
                    {selected && (
                      <motion.span
                        layoutId="k-switcher-selected"
                        className="k-switcher-selected-bg"
                        transition={SpringTransition(
                          reduceMotion,
                        )}
                        aria-hidden="true"
                      />
                    )}

                    <span className="k-switcher-incident-copy">
                      <strong>{incident.title}</strong>
                      <small>
                        {locationLabel(incident)}
                      </small>
                    </span>

                    <span className="k-switcher-incident-meta">
                      <span
                        className={`k-switcher-status is-${incident.status.toLowerCase()}`}
                      >
                        {incident.status}
                      </span>

                      <span className="k-switcher-severity">
                        S{incident.severity}
                      </span>

                      <ArrowUpRight
                        size={13}
                        aria-hidden="true"
                      />
                    </span>
                  </Link>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>

      <Link
        href="/"
        onClick={onNavigate}
        className="k-switcher-all"
      >
        View all incidents
        <ArrowUpRight size={13} aria-hidden="true" />
      </Link>

      <div
        className={`k-switcher-sync is-${syncState}`}
        role="status"
        aria-live="polite"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={syncState}
            className="k-switcher-sync-icon"
            initial={
              reduceMotion
                ? false
                : {
                    opacity: 0,
                    scale: 0.76,
                    y: 2,
                  }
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
            {syncState === "syncing" ? (
              <LoaderCircle
                size={13}
                className="k-switcher-loader"
              />
            ) : syncState === "error" ? (
              <AlertCircle size={13} />
            ) : (
              <CheckCircle2 size={13} />
            )}
          </motion.span>
        </AnimatePresence>

        <span className="k-switcher-sync-label">
          INCIDENT DATA
        </span>

        <strong>
          {syncState === "syncing"
            ? "SYNCING"
            : syncState === "error"
              ? "SYNC FAILED"
              : "SYNCED"}
        </strong>
      </div>
    </section>
  );
}
