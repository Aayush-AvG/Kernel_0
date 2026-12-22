"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  LoaderCircle,
  Plus,
} from "lucide-react";

import IncidentLocationPicker, {
  type IncidentLocationValue,
} from "./incident-location-picker";

export default function CreateIncidentForm() {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState("3");
  const [incidentType, setIncidentType] = useState("OTHER");
  const [location, setLocation] =
    useState<IncidentLocationValue | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitIncident(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    if (!location) {
      setError("Select an incident location first.");
      return;
    }

    if (title.trim().length < 3) {
      setError("Incident title must contain at least three characters.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch("/api/incidents", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          severity: Number(severity),
          incidentType,

          countryCode: location.countryCode,
          countryName: location.countryName,
          city: location.city,
          region: location.region,

          latitude: location.latitude,
          longitude: location.longitude,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(
          result.error || "Unable to create incident.",
        );
      }

      window.dispatchEvent(new Event("kernel0:incidents-updated"));
      router.push(`/incidents/${result.incident.id}`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "An unexpected error occurred.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="mx-auto w-full max-w-5xl space-y-7 px-4 py-8 sm:px-6 lg:px-8">
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-sm text-stone-500 transition hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100"
      >
        <ArrowLeft size={15} />
        Back to command centre
      </Link>

      <header className="border-b border-stone-200 pb-6 dark:border-zinc-800">
        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-stone-500 dark:text-zinc-400">
          Incident management
        </p>

        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
          Register an incident
        </h1>

        <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-500 dark:text-zinc-400">
          Establish the incident location and operational context.
          Geographic data discovery will begin automatically after creation.
        </p>
      </header>

      <form
        onSubmit={submitIncident}
        className="space-y-7"
      >
        <section className="grid gap-5 rounded-xl border border-stone-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 sm:grid-cols-2 sm:p-6">
          <label className="space-y-2">
            <span className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
              Incident title
            </span>

            <input
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. Flash flooding near the river basin"
              className="h-11 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-900 outline-none focus:border-stone-400 focus:ring-2 focus:ring-stone-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-zinc-800"
            />
          </label>

          <label className="space-y-2">
            <span className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
              Hazard type
            </span>
            <select
              value={incidentType}
              onChange={(event) => setIncidentType(event.target.value)}
              className="h-11 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-900 outline-none focus:border-stone-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="FLOODING">Flooding</option>
              <option value="EARTHQUAKE">Earthquake</option>
              <option value="LANDSLIDE">Landslide</option>
              <option value="FIRE">Fire</option>
              <option value="SEVERE_WEATHER">Severe weather</option>
              <option value="INFRASTRUCTURE_FAILURE">Infrastructure failure</option>
              <option value="HAZARDOUS_MATERIAL">Hazardous material</option>
              <option value="OTHER">Other / not yet known</option>
            </select>
          </label>

          <label className="space-y-2">
            <span className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
              Initial severity
            </span>

            <select
              value={severity}
              onChange={(event) => setSeverity(event.target.value)}
              className="h-11 w-full rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-900 outline-none focus:border-stone-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="1">1 · Low</option>
              <option value="2">2 · Guarded</option>
              <option value="3">3 · Elevated</option>
              <option value="4">4 · High</option>
              <option value="5">5 · Critical</option>
            </select>
          </label>

          <label className="space-y-2 sm:col-span-2">
            <span className="text-xs font-semibold text-stone-700 dark:text-zinc-300">
              Situation description
            </span>

            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={2000}
              rows={3}
              placeholder="Describe the known hazards, affected area and current situation..."
              className="w-full resize-y rounded-lg border border-stone-200 bg-white px-3 py-3 text-sm text-stone-900 outline-none focus:border-stone-400 focus:ring-2 focus:ring-stone-200 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:ring-zinc-800"
            />
          </label>
        </section>

        <section className="rounded-xl border border-stone-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950 sm:p-6">
          <IncidentLocationPicker
            value={location}
            onChange={setLocation}
          />
        </section>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300"
          >
            <AlertCircle size={17} className="mt-0.5 shrink-0" />
            {error}
          </div>
        )}

        <div className="flex flex-col-reverse justify-between gap-3 border-t border-stone-200 pt-5 dark:border-zinc-800 sm:flex-row sm:items-center">
          <p className="max-w-lg text-xs leading-5 text-stone-500 dark:text-zinc-400">
            Confirm the coordinates before registering. A named address
            is optional; exact geographic coordinates are required.
          </p>

          <button
            type="submit"
            disabled={submitting || !location}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-zinc-900 px-5 text-sm font-semibold text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
          >
            {submitting ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <Plus size={16} />
            )}
            {submitting ? "Registering incident..." : "Create incident"}
          </button>
        </div>
      </form>
    </section>
  );
}