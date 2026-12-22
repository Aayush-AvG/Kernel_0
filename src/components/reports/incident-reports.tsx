"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  FileText,
  FileUp,
  Search,
  CheckCircle2,
  Clock3,
  RefreshCw,
  Eye,
  X,
  Trash2,
  Download,
} from "lucide-react";

type Report = {
  id: string;
  filename: string;
  extractedText: string | null;
  storageKey?: string | null;
  contentType?: string | null;
  sizeBytes?: number | null;
  downloadUrl?: string | null;
  reviewed: boolean;
  createdAt: string;
};

type ApiResponse = {
  incident: { id: string; title: string } | null;
  reports: Report[];
  storageEnabled?: boolean;
};

export default function IncidentReports({ incidentId }: { incidentId: string }) {
  const [reports, setReports] = useState<Report[]>([]);
  const [incidentName, setIncidentName] = useState("");
  const [storageEnabled, setStorageEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"ALL" | "PENDING" | "REVIEWED">("ALL");
  const [selected, setSelected] = useState<Report | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Report | null>(null);
  const [deleting, setDeleting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const loadReports = useCallback(async () => {
    try {
      const response = await fetch(`/api/incident-reports?incidentId=${encodeURIComponent(incidentId)}`, {
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to load documents.");
      }

      const result = data as ApiResponse;

      setReports(result.reports ?? []);
      setIncidentName(result.incident?.title ?? "");
      setStorageEnabled(Boolean(result.storageEnabled));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load documents.",
      );
    } finally {
      setLoading(false);
    }
  }, [incidentId]);

  useEffect(() => {
    void loadReports();

    const interval = setInterval(() => {
      void loadReports();
    }, 30000);

    return () => clearInterval(interval);
  }, [loadReports]);

  async function handleUpload(
    event: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = event.target.files?.[0];

    if (!file) return;

    setError("");
    setSuccess("");

    const allowedExtensions = [".txt", ".md", ".csv"];
    const extension = file.name
      .slice(file.name.lastIndexOf("."))
      .toLowerCase();

    if (!allowedExtensions.includes(extension)) {
      setError("Only TXT, Markdown and CSV documents are supported.");
      event.target.value = "";
      return;
    }

    if (file.size > 1_000_000) {
      setError("The document must be smaller than 1 MB.");
      event.target.value = "";
      return;
    }

    setUploading(true);

    try {
      const body = new FormData();
      body.set("incidentId", incidentId);
      body.set("file", file);

      const response = await fetch("/api/incident-reports", {
        method: "POST",
        body,
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Upload failed.");
      }

      setSuccess(data.storedOriginal
        ? `${file.name} uploaded and stored in Neon Object Storage.`
        : `${file.name} added. Its extracted text is saved in Postgres; original-file storage is not configured.`);
      await loadReports();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to upload document.",
      );
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function updateReview(report: Report) {
    setError("");
    setSuccess("");

    try {
      const response = await fetch(
        `/api/incident-reports/${report.id}?incidentId=${encodeURIComponent(incidentId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewed: !report.reviewed }),
        },
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Unable to update review status.");
      }

      setSuccess(
        report.reviewed
          ? "Document reopened for review."
          : "Document marked as reviewed.",
      );

      await loadReports();

      if (selected?.id === report.id) {
        setSelected(data.report);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to update document.",
      );
    }
  }

  async function deleteReport() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setError("");
    try {
      const response = await fetch(
        `/api/incident-reports/${deleteTarget.id}?incidentId=${encodeURIComponent(incidentId)}`,
        { method: "DELETE" },
      );
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Unable to delete document.");
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
      setSuccess(result?.storageCleanupWarning
        ? "Document record deleted. The original object could not be removed from storage and may need manual cleanup."
        : "Document permanently deleted.");
      await loadReports();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete document.");
    } finally {
      setDeleting(false);
    }
  }

  const filteredReports = reports.filter((report) => {
    const matchesSearch = report.filename
      .toLowerCase()
      .includes(search.toLowerCase());

    const matchesFilter =
      filter === "ALL" ||
      (filter === "REVIEWED" && report.reviewed) ||
      (filter === "PENDING" && !report.reviewed);

    return matchesSearch && matchesFilter;
  });

  const reviewedCount = reports.filter((report) => report.reviewed).length;
  const pendingCount = reports.length - reviewedCount;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-7 pb-10">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Incident management
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-100">
            Document reports
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Store incident documents and track their review status.
          </p>
          {incidentName && (
            <p className="mt-2 text-xs text-zinc-500">
              Active incident:{" "}
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {incidentName}
              </span>
            </p>
          )}
          <p className="mt-2 text-[10px] text-zinc-500">Original file storage: {storageEnabled ? "Neon Object Storage connected" : "Not configured · extracted text remains in Postgres"}</p>
        </div>

        <div>
          <input
            ref={fileInput}
            type="file"
            accept=".txt,.md,.csv,text/plain,text/markdown,text/csv"
            className="hidden"
            onChange={handleUpload}
          />
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={uploading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
          >
            {uploading ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <FileUp className="h-4 w-4" />
            )}
            {uploading ? "Uploading..." : "Add document"}
          </button>
        </div>
      </div>

      {(error || success) && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            error
              ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300"
              : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300"
          }`}
        >
          {error || success}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <SummaryCard
          label="Total documents"
          value={reports.length}
          icon={<FileText className="h-4 w-4" />}
        />
        <SummaryCard
          label="Awaiting review"
          value={pendingCount}
          icon={<Clock3 className="h-4 w-4" />}
        />
        <SummaryCard
          label="Reviewed"
          value={reviewedCount}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
      </div>

      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex flex-col gap-3 border-b border-zinc-200 p-4 dark:border-zinc-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1">
            {(["ALL", "PENDING", "REVIEWED"] as const).map((item) => (
              <button
                key={item}
                onClick={() => setFilter(item)}
                className={`rounded-lg px-3 py-2 text-xs font-medium transition ${
                  filter === item
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                }`}
              >
                {item === "ALL"
                  ? "All documents"
                  : item === "PENDING"
                    ? "Awaiting review"
                    : "Reviewed"}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search documents..."
              className="w-full rounded-lg border border-zinc-200 bg-transparent py-2 pl-9 pr-3 text-sm text-zinc-900 outline-none focus:border-zinc-400 dark:border-zinc-700 dark:text-zinc-100"
            />
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-zinc-500">
            <RefreshCw className="h-4 w-4 animate-spin" />
            Loading documents...
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="flex flex-col items-center px-6 py-16 text-center">
            <div className="rounded-2xl bg-zinc-100 p-4 dark:bg-zinc-900">
              <FileText className="h-6 w-6 text-zinc-500" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              No documents found
            </h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-500">
              Add a text document to keep its extracted content attached to
              the active incident.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredReports.map((report) => (
              <div
                key={report.id}
                className="flex flex-col gap-3 p-4 transition hover:bg-zinc-50 dark:hover:bg-zinc-900/40 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="rounded-xl bg-zinc-100 p-3 dark:bg-zinc-900">
                    <FileText className="h-5 w-5 text-zinc-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {report.filename}
                    </p>
                    <p className="mt-1 text-xs text-zinc-500">
                      {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(report.createdAt))}
                      {" · "}
                      {report.extractedText?.length.toLocaleString("en-US") ?? 0}{" "}
                      characters
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                      report.reviewed
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400"
                        : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400"
                    }`}
                  >
                    {report.reviewed ? "Reviewed" : "Awaiting review"}
                  </span>

                  <button
                    onClick={() => setSelected(report)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    View text
                  </button>

                  {report.downloadUrl && (
                    <a
                      href={report.downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Original
                    </a>
                  )}

                  <button
                    onClick={() => setDeleteTarget(report)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-600 hover:border-red-400 hover:text-red-600 dark:border-zinc-700 dark:text-zinc-300"
                    aria-label={`Delete ${report.filename}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>

                  <button
                    onClick={() => void updateReview(report)}
                    className="rounded-lg px-3 py-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    {report.reviewed ? "Reopen" : "Mark reviewed"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {deleteTarget && (
        <div className="k0-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting) setDeleteTarget(null); }}>
          <section className="k0-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-report-title">
            <div className="k0-confirm-overline">DOCUMENT RECORD ACTION</div>
            <div className="k0-modal-heading">
              <div>
                <h2 id="delete-report-title">Delete document?</h2>
                <p>This removes the report record and its stored original file, if one exists.</p>
              </div>
              <button type="button" className="k0-icon-button" onClick={() => setDeleteTarget(null)} disabled={deleting} aria-label="Close"><X size={16} /></button>
            </div>
            <div className="k0-confirm-record"><span>SELECTED DOCUMENT</span><strong>{deleteTarget.filename}</strong></div>
            <div className="k0-modal-actions">
              <button type="button" className="k0-button k0-button-secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button>
              <button type="button" className="k0-button k0-button-danger" onClick={() => void deleteReport()} disabled={deleting}>{deleting ? "Deleting..." : "Delete permanently"}</button>
            </div>
          </section>
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <section className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950">
            <div className="flex items-start justify-between gap-4 border-b border-zinc-200 p-5 dark:border-zinc-800">
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
                  Extracted document text
                </p>
                <h2 className="mt-1 truncate text-base font-semibold text-zinc-900 dark:text-zinc-100">
                  {selected.filename}
                </h2>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                aria-label="Close document"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap wrap-wrap-break-word p-5 text-sm leading-7 text-zinc-700 dark:text-zinc-300">
              {selected.extractedText || "No extracted text available."}
            </pre>

            <div className="flex justify-end border-t border-zinc-200 p-4 dark:border-zinc-800">
              <button
                onClick={() => void updateReview(selected)}
                className="rounded-xl bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              >
                {selected.reviewed ? "Reopen for review" : "Mark as reviewed"}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: React.ReactNode;
}) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between text-zinc-500">
        <span className="text-sm">{label}</span>
        {icon}
      </div>
      <p className="mt-3 text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-100">
        {value.toLocaleString("en-US")}
      </p>
    </motion.div>
  );
}