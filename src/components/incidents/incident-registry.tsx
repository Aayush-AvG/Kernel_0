
"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronRight,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";

type IncidentStatus = "ACTIVE" | "CONTAINED" | "RESOLVED";
type Filter = "ALL" | IncidentStatus;

type IncidentRecord = {
  id: string;
  title: string;
  description: string | null;
  severity: number;
  status: IncidentStatus;
  countryCode: string | null;
  countryName: string | null;
  region: string | null;
  city: string | null;
  centerLatitude: number | null;
  centerLongitude: number | null;
  createdAt: string;
  updatedAt: string;
  counts: {
    requests: number;
    people: number;
    shelters: number;
    reports: number;
  };
};

type Props = {
  incidents: IncidentRecord[];
};

type Confirmation =
  | {
      kind: "DELETE";
      incident: IncidentRecord;
    }
  | {
      kind: "STATUS";
      incident: IncidentRecord;
      status: IncidentStatus;
    };

const filters: { value: Filter; label: string }[] = [
  { value: "ALL", label: "All" },
  { value: "ACTIVE", label: "Active" },
  { value: "CONTAINED", label: "Contained" },
  { value: "RESOLVED", label: "Resolved" },
];

function getLocation(incident: IncidentRecord) {
  const parts = [
    incident.city,
    incident.region,
    incident.countryName,
  ].filter(Boolean);

  if (parts.length) return parts.join(", ");

  if (
    incident.centerLatitude !== null &&
    incident.centerLongitude !== null
  ) {
    return `${incident.centerLatitude.toFixed(4)}, ${incident.centerLongitude.toFixed(4)}`;
  }

  return "Location not specified";
}

function severityLabel(severity: number) {
  if (severity >= 5) return "Critical";
  if (severity === 4) return "Severe";
  if (severity === 3) return "High";
  if (severity === 2) return "Moderate";
  return "Low";
}

function StatusBadge({ status }: { status: IncidentStatus }) {
  const labels: Record<IncidentStatus, string> = {
    ACTIVE: "ACTIVE",
    CONTAINED: "CONTAINED",
    RESOLVED: "RESOLVED",
  };

  return (
    <span className={`k0-status-badge is-${status.toLowerCase()}`}>
      {labels[status]}
    </span>
  );
}

function formatDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Unknown";

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function IncidentRegistry({ incidents }: Props) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();

  const [filter, setFilter] = useState<Filter>("ALL");
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const [editing, setEditing] = useState<IncidentRecord | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSeverity, setEditSeverity] = useState("3");
  const [editCity, setEditCity] = useState("");
  const [editRegion, setEditRegion] = useState("");
  const [editCountryName, setEditCountryName] = useState("");
  const [editCountryCode, setEditCountryCode] = useState("");
  const [editLatitude, setEditLatitude] = useState("");
  const [editLongitude, setEditLongitude] = useState("");
  const [saving, setSaving] = useState(false);

  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [confirmationError, setConfirmationError] = useState("");
  const [confirming, setConfirming] = useState(false);

  const activeCount = incidents.filter(
    (incident) => incident.status === "ACTIVE",
  ).length;

  const containedCount = incidents.filter(
    (incident) => incident.status === "CONTAINED",
  ).length;

  const resolvedCount = incidents.filter(
    (incident) => incident.status === "RESOLVED",
  ).length;

  const peopleCount = incidents.reduce(
    (sum, incident) => sum + incident.counts.people,
    0,
  );

  const visibleIncidents = useMemo(() => {
    const query = search.trim().toLowerCase();

    return incidents.filter((incident) => {
      if (filter !== "ALL" && incident.status !== filter) return false;
      if (!query) return true;

      return [
        incident.title,
        incident.description,
        incident.city,
        incident.region,
        incident.countryName,
        incident.id,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [incidents, filter, search]);

  function startEditing(incident: IncidentRecord) {
    setEditing(incident);
    setEditTitle(incident.title);
    setEditDescription(incident.description ?? "");
    setEditSeverity(String(incident.severity));
    setEditCity(incident.city ?? "");
    setEditRegion(incident.region ?? "");
    setEditCountryName(incident.countryName ?? "");
    setEditCountryCode(incident.countryCode ?? "");
    setEditLatitude(incident.centerLatitude === null ? "" : String(incident.centerLatitude));
    setEditLongitude(incident.centerLongitude === null ? "" : String(incident.centerLongitude));
    setError("");
    setNotice("");
  }

  async function updateIncident(
    incident: IncidentRecord,
    changes: Record<string, unknown>,
    successMessage: string,
  ) {
    setBusyId(incident.id);
    setError("");
    setNotice("");

    try {
      const response = await fetch(`/api/incidents/${incident.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
        cache: "no-store",
      });

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          result?.error || `Unable to update incident (${response.status}).`,
        );
      }

      setNotice(successMessage);
      setEditing(null);
      window.dispatchEvent(new Event("kernel0:incidents-updated"));
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update incident.",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editing || saving) return;

    const severity = Number(editSeverity);

    if (!Number.isInteger(severity) || severity < 1 || severity > 5) {
      setError("Severity must be between 1 and 5.");
      return;
    }

    if (editTitle.trim().length < 3) {
      setError("Incident title must contain at least three characters.");
      return;
    }

    const hasLatitude = editLatitude.trim() !== "";
    const hasLongitude = editLongitude.trim() !== "";
    if (hasLatitude !== hasLongitude) {
      setError("Provide both latitude and longitude, or leave both empty.");
      return;
    }
    const latitude = hasLatitude ? Number(editLatitude) : undefined;
    const longitude = hasLongitude ? Number(editLongitude) : undefined;
    if (hasLatitude && (!Number.isFinite(latitude) || latitude! < -90 || latitude! > 90 || !Number.isFinite(longitude) || longitude! < -180 || longitude! > 180)) {
      setError("Enter valid coordinates within latitude ±90 and longitude ±180.");
      return;
    }

    setSaving(true);

    await updateIncident(
      editing,
      {
        title: editTitle.trim(),
        description: editDescription.trim() || null,
        severity,
        city: editCity.trim() || null,
        region: editRegion.trim() || null,
        countryName: editCountryName.trim() || null,
        countryCode: editCountryCode.trim() || null,
        ...(hasLatitude ? { latitude, longitude } : {}),
      },
      "Incident details updated. Geographic data will refresh if its location changed.",
    );

    setSaving(false);
  }

  function requestStatusChange(
    incident: IncidentRecord,
    status: IncidentStatus,
  ) {
    setConfirmation({ kind: "STATUS", incident, status });
    setConfirmationError("");
    setError("");
  }

  function requestDeleteIncident(incident: IncidentRecord) {
    setConfirmation({ kind: "DELETE", incident });
    setConfirmationError("");
    setError("");
  }

  function closeConfirmation() {
    if (confirming) return;
    setConfirmation(null);
    setConfirmationError("");
  }

  async function confirmAction() {
    if (!confirmation || confirming) return;

    const current = confirmation;
    const incident = current.incident;

    setConfirming(true);
    setBusyId(incident.id);
    setConfirmationError("");
    setError("");
    setNotice("");

    try {
      if (current.kind === "STATUS") {
        const response = await fetch(`/api/incidents/${incident.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: current.status }),
          cache: "no-store",
        });

        const result = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(
            result?.error ||
              `Unable to change incident status (${response.status}).`,
          );
        }

        setConfirmation(null);
        setNotice(
          `Incident marked ${current.status.toLowerCase()}.`,
        );
        window.dispatchEvent(new Event("kernel0:incidents-updated"));
        router.refresh();
        return;
      }

      const response = await fetch(`/api/incidents/${incident.id}`, {
        method: "DELETE",
        cache: "no-store",
      });

      const result = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          [
            result?.error || `Deletion failed (${response.status}).`,
            result?.details,
          ]
            .filter(Boolean)
            .join(" "),
        );
      }

      if (!result?.success) {
        throw new Error("The server did not confirm the deletion.");
      }

      const removed = result.deleted ?? {};

      setConfirmation(null);
      setNotice(
        `Deleted "${incident.title}". Removed ${removed.requests ?? 0} requests, ${removed.assignments ?? 0} assignments, ${removed.shelters ?? 0} shelters and ${removed.roadNodes ?? 0} road nodes.${result.storageCleanupWarning ? " Some stored report objects need manual cleanup." : ""}`,
      );

      window.dispatchEvent(new Event("kernel0:incidents-updated"));
      router.refresh();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "The operation failed.";

      if (current.kind === "DELETE") {
        setConfirmationError(message);
      } else {
        setConfirmation(null);
        setError(message);
      }
    } finally {
      setConfirming(false);
      setBusyId(null);
    }
  }

  const confirmationIsDelete = confirmation?.kind === "DELETE";

  const confirmationTitle = !confirmation
    ? ""
    : confirmation.kind === "DELETE"
      ? "Delete incident permanently?"
      : confirmation.status === "RESOLVED"
        ? "Resolve this incident?"
        : confirmation.status === "CONTAINED"
          ? "Mark incident as contained?"
          : "Reopen this incident?";

  const confirmationDescription = !confirmation
    ? ""
    : confirmation.kind === "DELETE"
      ? "This permanently removes the incident and its operational records. Linked field reports are retained without an incident link. This action cannot be undone."
      : confirmation.status === "RESOLVED"
        ? "The incident will be marked resolved and retained in the registry. You can reopen it later if the situation changes."
        : confirmation.status === "CONTAINED"
          ? "This changes the incident state to contained. Its evacuation records and allocations remain intact."
          : "This returns the incident to active operations.";

  return (
    <div className="k0-registry">
      <section className="k0-registry-heading">
        <div>
          <h1>Incident registry</h1>
          <p>
            A live register of incidents, response activity and evacuation
            demand across locations.
          </p>
        </div>

        <Link href="/incidents/new" className="k0-button k0-button-primary">
          <Plus size={15} />
          Register incident
        </Link>
      </section>

      {notice && (
        <div className="k0-feedback is-success" role="status">
          <Check size={15} />
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="k0-feedback is-error" role="alert">
          <AlertTriangle size={15} />
          <span>{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss">
            <X size={14} />
          </button>
        </div>
      )}

      <section className="k0-registry-metrics" aria-label="Registry summary">
        <article className="k0-registry-metric">
          <div className="k0-registry-metric-top">
            <span>Recorded incidents</span>
            <span className="k0-metric-index">01</span>
          </div>
          <strong>{incidents.length.toLocaleString("en-US")}</strong>
          <small>All recorded locations</small>
        </article>

        <article className="k0-registry-metric">
          <div className="k0-registry-metric-top">
            <span>Active operations</span>
            <span className="k0-metric-index">02</span>
          </div>
          <strong>{activeCount.toLocaleString("en-US")}</strong>
          <small>Requiring coordination</small>
        </article>

        <article className="k0-registry-metric">
          <div className="k0-registry-metric-top">
            <span>Contained</span>
            <span className="k0-metric-index">03</span>
          </div>
          <strong>{containedCount.toLocaleString("en-US")}</strong>
          <small>Under control</small>
        </article>

        <article className="k0-registry-metric">
          <div className="k0-registry-metric-top">
            <span>People registered</span>
            <span className="k0-metric-index">04</span>
          </div>
          <strong>{peopleCount.toLocaleString("en-US")}</strong>
          <small>Across evacuation requests</small>
        </article>
      </section>

      <section className="k0-registry-panel">
        <div className="k0-registry-toolbar">
          <div>
            <h2>Operations register</h2>
            <p>
              {visibleIncidents.length.toLocaleString("en-US")} displayed
              <span className="k0-toolbar-separator">/</span>
              {incidents.length.toLocaleString("en-US")} total
              <span className="k0-toolbar-separator">·</span>
              {resolvedCount.toLocaleString("en-US")} resolved and retained
            </p>
          </div>

          <div className="k0-registry-tools">
            <label className="k0-search-field">
              <Search size={15} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search incidents"
                aria-label="Search incidents"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                >
                  <X size={13} />
                </button>
              )}
            </label>

            <button
              type="button"
              className="k0-button k0-button-secondary k0-refresh-button"
              onClick={() => router.refresh()}
              title="Refresh incident registry"
            >
              <RefreshCw size={14} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div
          className="k0-registry-filters"
          role="tablist"
          aria-label="Filter incidents"
        >
          {filters.map((item) => {
            const count =
              item.value === "ALL"
                ? incidents.length
                : incidents.filter(
                    (incident) => incident.status === item.value,
                  ).length;

            return (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={filter === item.value}
                className={`k0-filter-tab ${
                  filter === item.value ? "is-active" : ""
                }`}
                onClick={() => setFilter(item.value)}
              >
                {filter === item.value && (
                  <motion.span
                    layoutId="registry-active-filter"
                    className="k0-filter-active"
                    transition={
  reduceMotion
    ? { duration: 0 }
    : { type: "spring", stiffness: 360, damping: 34, mass: 0.9 }
}
                    aria-hidden="true"
                  />
                )}
                <span className="k0-filter-label">{item.label}</span>
                <span className="k0-filter-count">{count}</span>
              </button>
            );
          })}
        </div>

        {visibleIncidents.length === 0 ? (
          <div className="k0-registry-empty">
            <span className="k0-empty-index">K0 / 00</span>
            <h3>
              {incidents.length === 0
                ? "No incidents registered"
                : "No matching incidents"}
            </h3>
            <p>
              {incidents.length === 0
                ? "Register an incident to open an operational workspace."
                : "Try another search term or status filter."}
            </p>

            {incidents.length === 0 && (
              <Link
                href="/incidents/new"
                className="k0-button k0-button-primary"
              >
                <Plus size={14} />
                Register first incident
              </Link>
            )}
          </div>
        ) : (
          <div className="k0-incident-list">
            <AnimatePresence initial={false} mode="popLayout">
            {visibleIncidents.map((incident, index) => {
              const isBusy = busyId === incident.id;
              const isDemo = incident.title.startsWith("TEST DATA");

              return (
                <motion.article
                  layout
                  initial={reduceMotion ? false : { opacity: 0, y: 9 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -5 }}
                  transition={reduceMotion ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="k0-incident-row"
                  key={incident.id}
                >
                  <div className="k0-incident-index">
                    {String(index + 1).padStart(2, "0")}
                  </div>

                  <div className="k0-incident-main">
                    <div className="k0-incident-title-line">
                      <Link
                        href={`/incidents/${incident.id}`}
                        className="k0-incident-title"
                      >
                        {incident.title}
                        <ArrowUpRight size={13} />
                      </Link>

                      <StatusBadge status={incident.status} />

                      {isDemo && (
                        <span className="k0-demo-badge">DEMO RECORD</span>
                      )}
                    </div>

                    <p className="k0-incident-location">
                      {getLocation(incident)}
                    </p>

                    {incident.description && (
                      <p className="k0-incident-description">
                        {incident.description}
                      </p>
                    )}

                    <div className="k0-incident-facts">
                      <span>
                        Severity <strong>{incident.severity}/5</strong>
                        <small>{severityLabel(incident.severity)}</small>
                      </span>
                      <span>
                        Requests <strong>{incident.counts.requests}</strong>
                      </span>
                      <span>
                        People <strong>{incident.counts.people.toLocaleString("en-US")}</strong>
                      </span>
                      <span>
                        Shelters <strong>{incident.counts.shelters}</strong>
                      </span>
                      <span>
                        Reports <strong>{incident.counts.reports}</strong>
                      </span>
                    </div>

                    <p className="k0-incident-updated">
                      Updated {formatDate(incident.updatedAt)}
                    </p>
                  </div>

                  <div className="k0-incident-actions">
                    <Link
                      href={`/incidents/${incident.id}`}
                      className="k0-button k0-button-primary k0-open-button"
                    >
                      Open workspace
                      <ChevronRight size={14} />
                    </Link>

                    <>
                        <button
                          type="button"
                          className="k0-icon-button"
                          onClick={() => startEditing(incident)}
                          disabled={isBusy}
                          title="Edit incident"
                          aria-label={`Edit ${incident.title}`}
                        >
                          <Pencil size={14} />
                        </button>

                        {incident.status === "ACTIVE" ? (
                          <button
                            type="button"
                            className="k0-action-button"
                            onClick={() =>
                              requestStatusChange(incident, "CONTAINED")
                            }
                            disabled={isBusy}
                          >
                            Contain
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="k0-action-button"
                            onClick={() =>
                              requestStatusChange(incident, "ACTIVE")
                            }
                            disabled={isBusy}
                          >
                            Reopen
                          </button>
                        )}

                        <button
                          type="button"
                          className="k0-icon-button is-danger"
                          onClick={() => requestDeleteIncident(incident)}
                          disabled={isBusy}
                          title="Permanently delete incident"
                          aria-label={`Delete ${incident.title}`}
                        >
                          {isBusy ? (
                            <Loader2 size={14} className="k0-spin" />
                          ) : (
                            <Trash2 size={14} />
                          )}
                        </button>

                        {incident.status !== "RESOLVED" && (
                          <button
                            type="button"
                            className="k0-action-button is-resolve"
                            onClick={() => requestStatusChange(incident, "RESOLVED")}
                            disabled={isBusy}
                          >
                            Resolve
                          </button>
                        )}
                    </>
                  </div>
                </motion.article>
              );
            })}
            </AnimatePresence>
          </div>
        )}
      </section>

      

      {editing && (
        <div
          className="k0-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !saving) {
              setEditing(null);
            }
          }}
        >
          <section
            className="k0-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-incident-title"
          >
            <div className="k0-modal-heading">
              <div>
                <span className="k0-eyebrow">INCIDENT RECORD / EDIT</span>
                <h2 id="edit-incident-title">Edit incident</h2>
                <p>Update the incident record and response severity.</p>
              </div>

              <button
                type="button"
                className="k0-icon-button"
                onClick={() => setEditing(null)}
                disabled={saving}
                aria-label="Close editor"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={saveEdit} className="k0-form">
              <label>
                Incident title
                <input
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                  minLength={3}
                  maxLength={120}
                  required
                />
              </label>

              <label>
                Description
                <textarea
                  value={editDescription}
                  onChange={(event) => setEditDescription(event.target.value)}
                  rows={4}
                  maxLength={4000}
                  placeholder="Describe the incident and known conditions..."
                />
              </label>

              <label>
                Severity
                <select
                  value={editSeverity}
                  onChange={(event) => setEditSeverity(event.target.value)}
                >
                  <option value="1">1 / Low</option>
                  <option value="2">2 / Moderate</option>
                  <option value="3">3 / High</option>
                  <option value="4">4 / Severe</option>
                  <option value="5">5 / Critical</option>
                </select>
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label>City<input value={editCity} onChange={(event) => setEditCity(event.target.value)} maxLength={120} /></label>
                <label>Region / state<input value={editRegion} onChange={(event) => setEditRegion(event.target.value)} maxLength={120} /></label>
                <label>Country<input value={editCountryName} onChange={(event) => setEditCountryName(event.target.value)} maxLength={100} /></label>
                <label>Country code<input value={editCountryCode} onChange={(event) => setEditCountryCode(event.target.value)} maxLength={2} /></label>
                <label>Latitude<input inputMode="decimal" value={editLatitude} onChange={(event) => setEditLatitude(event.target.value)} placeholder="27.7083" /></label>
                <label>Longitude<input inputMode="decimal" value={editLongitude} onChange={(event) => setEditLongitude(event.target.value)} placeholder="85.3206" /></label>
              </div>

              {error && <p className="k0-dialog-error">{error}</p>}

              <div className="k0-modal-actions">
                <button
                  type="button"
                  className="k0-button k0-button-secondary"
                  onClick={() => setEditing(null)}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  className="k0-button k0-button-primary"
                  disabled={saving}
                >
                  {saving ? "Saving..." : "Save changes"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {confirmation && (
        <div
          className="k0-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeConfirmation();
            }
          }}
        >
          <section
            className={`k0-modal k0-confirm-modal ${
              confirmationIsDelete ? "is-destructive" : ""
            }`}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirmation-title"
            aria-describedby="confirmation-description"
          >
            <div className="k0-confirm-overline">
              {confirmationIsDelete
                ? "PERMANENT RECORD ACTION"
                : "INCIDENT STATUS CHANGE"}
            </div>

            <div className="k0-modal-heading">
              <div>
                <h2 id="confirmation-title">{confirmationTitle}</h2>
                <p id="confirmation-description">
                  {confirmationDescription}
                </p>
              </div>

              <button
                type="button"
                className="k0-icon-button"
                onClick={closeConfirmation}
                disabled={confirming}
                aria-label="Close confirmation"
              >
                <X size={16} />
              </button>
            </div>

            <div className="k0-confirm-record">
              <span>SELECTED INCIDENT</span>
              <strong>{confirmation.incident.title}</strong>
              <small>{getLocation(confirmation.incident)}</small>
            </div>

            {confirmationIsDelete && (
              <div className="k0-delete-consequences">
                <p>Records to be permanently removed</p>

                <div>
                  <span>Evacuation requests</span>
                  <strong>{confirmation.incident.counts.requests}</strong>
                </div>
                <div>
                  <span>Shelters</span>
                  <strong>{confirmation.incident.counts.shelters}</strong>
                </div>
                <div>
                  <span>Incident reports</span>
                  <strong>{confirmation.incident.counts.reports}</strong>
                </div>
                <div>
                  <span>Road network and audit history</span>
                  <strong>All</strong>
                </div>
              </div>
            )}

            {confirmationIsDelete && (
              <p className="k0-confirm-retention">
                Linked field reports are retained without an incident link. Shared geographic cache records are not deleted.
              </p>
            )}

            {confirmationError && (
              <div className="k0-delete-error" role="alert">
                <strong>Action failed</strong>
                <span>{confirmationError}</span>
              </div>
            )}

            <div className="k0-modal-actions">
              <button
                type="button"
                className="k0-button k0-button-secondary"
                onClick={closeConfirmation}
                disabled={confirming}
              >
                Cancel
              </button>

              <button
                type="button"
                className={`k0-button ${
                  confirmationIsDelete
                    ? "k0-button-danger"
                    : "k0-button-primary"
                }`}
                onClick={() => void confirmAction()}
                disabled={confirming}
              >
                {confirming && <Loader2 size={14} className="k0-spin" />}
                {confirming
                  ? "Processing..."
                  : confirmationIsDelete
                    ? "Delete permanently"
                    : "Confirm change"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
