"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  Plus,
  RefreshCw,
  MapPin,
  Pencil,
  X,
  Check,
  AlertCircle,
  Trash2,
} from "lucide-react";

type Shelter = {
  id: string;
  name: string;
  facilityType: string;
  latitude: number;
  longitude: number;
  capacity: number;
  occupied: number;
  available: number;
  occupancyRate: number;
  isAvailable: boolean;
  isVerified: boolean;
  source: string;
  sourceRef: string | null;
  assignmentCount: number;
};

type ShelterForm = {
  name: string;
  facilityType: string;
  latitude: string;
  longitude: string;
  capacity: string;
  isAvailable: boolean;
};

const emptyForm: ShelterForm = {
  name: "",
  facilityType: "Shelter",
  latitude: "",
  longitude: "",
  capacity: "",
  isAvailable: true,
};

export default function ShelterOperations({ incidentId }: { incidentId: string }) {
  const [shelters, setShelters] = useState<Shelter[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [incidentName, setIncidentName] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Shelter | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState<ShelterForm>(emptyForm);

  const loadShelters = useCallback(async () => {
    try {
      setError("");

      const response = await fetch(`/api/shelters?incidentId=${encodeURIComponent(incidentId)}`, {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load shelters.");
      }

      setShelters(data.shelters ?? []);
      setIncidentName(data.incident?.title ?? "");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load shelters.",
      );
    } finally {
      setLoading(false);
    }
  }, [incidentId]);

  useEffect(() => {
    loadShelters();

    const interval = setInterval(loadShelters, 30000);
    return () => clearInterval(interval);
  }, [loadShelters]);

  const updateForm = (key: keyof ShelterForm, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const openCreateForm = () => {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
  };

  const openEditForm = (shelter: Shelter) => {
    setEditingId(shelter.id);
    setForm({
      name: shelter.name,
      facilityType: shelter.facilityType || "Shelter",
      latitude: String(shelter.latitude),
      longitude: String(shelter.longitude),
      capacity: String(shelter.capacity),
      isAvailable: shelter.isAvailable,
    });
    setShowForm(true);
  };

  const submitForm = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const latitude = Number(form.latitude);
    const longitude = Number(form.longitude);
    const capacity = Number(form.capacity);

    if (
      !form.name.trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !Number.isInteger(capacity) ||
      capacity <= 0
    ) {
      setError("Enter valid shelter details and a positive whole-number capacity.");
      return;
    }

    setSaving(true);
    setError("");

    try {
      const response = await fetch(
        editingId ? `/api/shelters/${editingId}` : "/api/shelters",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name.trim(),
            facilityType: form.facilityType,
            latitude,
            longitude,
            capacity,
            isAvailable: form.isAvailable,
            ...(!editingId ? { incidentId } : {}),
          }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to save shelter.");
      }

      setShowForm(false);
      setForm(emptyForm);
      setEditingId(null);
      await loadShelters();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save shelter.",
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleVerification = async (shelter: Shelter) => {
    if (!shelter.isVerified && !window.confirm(
      `Confirm that you have independently checked ${shelter.name}, its current use, location, operating status and capacity. Verification makes it eligible to be activated for evacuation planning.`
    )) return;

    setError("");
    try {
      const response = await fetch(`/api/shelters/${shelter.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isVerified: !shelter.isVerified }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update verification.");
      await loadShelters();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update verification.");
    }
  };

  const toggleAvailability = async (shelter: Shelter) => {
    if (!shelter.isVerified) {
      setError("Verify this facility before making it available for evacuation assignments.");
      return;
    }
    setError("");

    try {
      const response = await fetch(`/api/shelters/${shelter.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isAvailable: !shelter.isAvailable }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to update shelter.");
      }

      await loadShelters();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update shelter.",
      );
    }
  };

  async function deleteShelter() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError("");
    try {
      const response = await fetch(`/api/shelters/${deleteTarget.id}`, { method: "DELETE" });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Unable to delete shelter.");
      setDeleteTarget(null);
      await loadShelters();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete shelter.");
    } finally {
      setDeleting(false);
    }
  }

  const verifiedShelters = shelters.filter((shelter) => shelter.isVerified);

  const totalCapacity = verifiedShelters.reduce(
    (sum, shelter) => sum + shelter.capacity,
    0,
  );

  const totalOccupied = verifiedShelters.reduce(
    (sum, shelter) => sum + shelter.occupied,
    0,
  );

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-zinc-500">
            Field operations
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
            Shelter management
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {incidentName || "No active incident"} 
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={loadShelters}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 px-3 py-2 text-sm text-zinc-700 transition hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
          >
            <RefreshCw size={15} />
            Refresh
          </button>

          <button
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
          >
            <Plus size={15} />
            Add shelter
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
          <AlertCircle size={17} className="mt-0.5 shrink-0" />
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard
          label="Verified shelters"
          value={verifiedShelters.length}
          detail={`${shelters.length - verifiedShelters.length} unverified candidate(s)`}
        />
        <SummaryCard
          label="Total capacity"
      value={totalCapacity}
          detail="People"
        />
        <SummaryCard
          label="Current occupancy"
          value={totalOccupied}
          detail={`${Math.max(0, totalCapacity - totalOccupied).toLocaleString()} spaces remaining`}
        />
      </div>

      {showForm && (
        <form
          onSubmit={submitForm}
          className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">
              {editingId ? "Edit shelter" : "Register a shelter"}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              aria-label="Close form"
            >
              <X size={18} />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Shelter name">
              <input
                required
                value={form.name}
                onChange={(event) => updateForm("name", event.target.value)}
                placeholder="e.g. Community Relief Centre"
                className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/15 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-400"
              />
            </Field>

            <Field label="Facility type">
              <select
                value={form.facilityType}
                onChange={(event) => updateForm("facilityType", event.target.value)}
                className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/15 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-400"
              >
                {[
                  "Shelter",
                  "Emergency shelter",
                  "Social shelter",
                  "Assembly point",
                  "Hospital",
                  "Healthcare centre",
                  "Health post",
                  "Clinic",
                  "Primary care / doctor's office",
                  "Dental clinic",
                  "School",
                  "Community centre",
                  "Mapped facility",
                ].map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </Field>

            <Field label="Capacity">
              <input
                required
                type="number"
                min="1"
                step="1"
                value={form.capacity}
                onChange={(event) => updateForm("capacity", event.target.value)}
                placeholder="Maximum people"
                className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/15 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-400"
              />
            </Field>

            <Field label="Latitude">
              <input
                required
                type="number"
                step="any"
                min="-90"
                max="90"
                value={form.latitude}
                onChange={(event) => updateForm("latitude", event.target.value)}
                placeholder="e.g. 27.7172"
                className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/15 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-400"
              />
            </Field>

            <Field label="Longitude">
              <input
                required
                type="number"
                step="any"
                min="-180"
                max="180"
                value={form.longitude}
                onChange={(event) => updateForm("longitude", event.target.value)}
                placeholder="e.g. 85.3240"
                className="w-full rounded-lg border border-zinc-300 bg-transparent px-3 py-2.5 text-sm text-zinc-900 outline-none transition focus:border-zinc-500 focus:ring-2 focus:ring-zinc-500/15 dark:border-zinc-700 dark:text-zinc-100 dark:focus:border-zinc-400"
              />
            </Field>
          </div>

          <label className="mt-4 flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={form.isAvailable}
              onChange={(event) =>
                updateForm("isAvailable", event.target.checked)
              }
              className="rounded border-zinc-300"
            />
            Shelter is available for new assignments
          </label>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-zinc-200 px-4 py-2 text-sm dark:border-zinc-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              <Check size={15} />
              {saving ? "Saving..." : editingId ? "Save changes" : "Register shelter"}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-xl border border-zinc-200 p-10 text-center text-sm text-zinc-500 dark:border-zinc-800">
          Loading shelter records...
        </div>
      ) : shelters.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 px-6 py-12 text-center dark:border-zinc-700">
          <MapPin className="mx-auto text-zinc-400" size={25} />
          <h3 className="mt-3 font-medium text-zinc-900 dark:text-zinc-100">
            No shelters registered
          </h3>
          <p className="mt-1 text-sm text-zinc-500">
            Add a shelter to make it available to the allocation system.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3 dark:border-zinc-800">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Shelter registry
            </h2>
            <span className="text-xs text-zinc-500">
              Updates every 30 seconds
            </span>
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {shelters.map((shelter) => (
              <motion.article key={shelter.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium text-zinc-900 dark:text-zinc-100">
                        {shelter.name}
                      </h3>
                      <span className="rounded-md border border-zinc-200 px-2 py-0.5 text-xs text-zinc-600 dark:border-zinc-700 dark:text-zinc-300">
                        {shelter.facilityType || "Shelter"}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          shelter.isVerified
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                        }`}
                      >
                        {shelter.isVerified ? "Verified" : "Unverified candidate"}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${shelter.isVerified && shelter.isAvailable ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400"}`}>
                        {shelter.isAvailable && shelter.isVerified ? "Available" : "Unavailable"}
                      </span>
                    </div>

                    <p className="mt-1 flex items-center gap-1 text-xs text-zinc-500">
                      <MapPin size={13} />
                      {shelter.latitude.toFixed(5)}, {shelter.longitude.toFixed(5)}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      {shelter.source === "OPENSTREETMAP" ? "Mapped facility candidate · OpenStreetMap" : "Manually registered shelter"}
                      {shelter.sourceRef ? ` · ${shelter.sourceRef}` : ""}
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <button
                      onClick={() => openEditForm(shelter)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <Pencil size={13} />
                      Edit
                    </button>
                    <button
                      onClick={() => setDeleteTarget(shelter)}
                      disabled={shelter.assignmentCount > 0}
                      title={shelter.assignmentCount > 0 ? "Shelter has assignment history; disable it instead." : "Permanently delete shelter"}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-600 hover:border-red-400 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
                    >
                      <Trash2 size={13} />
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleVerification(shelter)}
                      className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-50 dark:border-amber-900 dark:text-amber-200 dark:hover:bg-amber-950/40"
                      title={shelter.isVerified ? "Remove operational verification" : "Confirm this facility has been independently checked"}
                    >
                      {shelter.isVerified ? "Unverify" : "Verify facility"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleAvailability(shelter)}
                      disabled={!shelter.isVerified}
                      title={!shelter.isVerified ? "Verify the facility before activating it" : undefined}
                      className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs text-zinc-700 hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      {!shelter.isVerified ? "Verify first" : shelter.isAvailable ? "Disable" : "Enable"}
                    </button>
                  </div>
                </div>

                {!shelter.isVerified && (
                  <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
                    This mapped candidate is excluded from AI evacuation recommendations until an operator independently verifies its location, operation, safety and usable capacity, then marks it available.
                  </p>
                )}

                <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <Metric label="Capacity" value={shelter.capacity} />
                  <Metric label="Occupied" value={shelter.occupied} />
                  <Metric label="Available spaces" value={shelter.available} />
                  <Metric label="Assignments" value={shelter.assignmentCount} />
                </div>

                <div className="mt-4">
                  <div className="mb-1.5 flex justify-between text-xs text-zinc-500">
                    <span>Occupancy</span>
                    <span>{shelter.occupancyRate}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full ${
                        shelter.occupancyRate >= 90
                          ? "bg-red-500"
                          : shelter.occupancyRate >= 70
                            ? "bg-amber-500"
                            : "bg-emerald-500"
                      }`}
                      style={{
                        width: `${Math.min(100, shelter.occupancyRate)}%`,
                      }}
                    />
                  </div>
                </div>
              </motion.article>
            ))}
          </div>
        </div>
      )}

      {deleteTarget && (
        <div className="k0-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setDeleteTarget(null); }}>
          <section className="k0-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-shelter-title">
            <div className="k0-confirm-overline">SHELTER RECORD ACTION</div>
            <div className="k0-modal-heading">
              <div>
                <h2 id="delete-shelter-title">Remove shelter?</h2>
                <p>This permanently removes the shelter record. Shelters with assignment history must be disabled instead.</p>
              </div>
              <button type="button" className="k0-icon-button" onClick={() => setDeleteTarget(null)} disabled={deleting} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="k0-confirm-record"><span>SELECTED SHELTER</span><strong>{deleteTarget.name}</strong><small>{deleteTarget.latitude.toFixed(5)}, {deleteTarget.longitude.toFixed(5)}</small></div>
            <div className="k0-modal-actions">
              <button type="button" className="k0-button k0-button-secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button>
              <button type="button" className="k0-button k0-button-danger" onClick={() => void deleteShelter()} disabled={deleting}>{deleting ? "Deleting..." : "Delete permanently"}</button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}

function SummaryCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-100">
        {value.toLocaleString()}
      </p>
      <p className="mt-1 text-xs text-zinc-500">{detail}</p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
        {value.toLocaleString()}
      </p>
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5 text-sm text-zinc-600 dark:text-zinc-400">
      {label}
      {children}
    </label>
  );
}