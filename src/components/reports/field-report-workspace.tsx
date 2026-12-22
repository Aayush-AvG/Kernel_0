"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle, Check, Clock3, FilePlus2,
  MapPin, Pencil, RefreshCw, Search, ShieldCheck, Trash2, X,
  XCircle, ArrowUpRight, LoaderCircle,
} from "lucide-react";
import IncidentLocationPicker, { type IncidentLocationValue } from "@/components/location/incident-location-picker";
import AIIncidentTriage from "@/components/ai/ai-incident-triage";

type Status = "PENDING" | "VERIFIED" | "REJECTED";
type Report = {
  id: string; title: string; reportType: string; description: string;
  reporterName: string | null; reporterContact: string | null;
  locationText: string; countryCode: string | null; countryName: string | null;
  region: string | null; city: string | null; latitude: number; longitude: number;
  severity: number; status: Status; reviewNotes: string | null;
  reviewedAt: string | null; createdAt: string; updatedAt: string;
  incident: { id: string; title: string; status: string } | null;
};

type Counts = { PENDING?: number; VERIFIED?: number; REJECTED?: number };

const TYPES = [
  ["FLOODING", "Flooding"], ["EARTHQUAKE", "Earthquake"],
  ["LANDSLIDE", "Landslide"], ["FIRE", "Fire"],
  ["SEVERE_WEATHER", "Severe weather"],
  ["INFRASTRUCTURE_FAILURE", "Infrastructure failure"],
  ["HAZARDOUS_MATERIAL", "Hazardous material"], ["OTHER", "Other"],
] as const;

const statusLabels: Record<Status, string> = {
  PENDING: "Awaiting review", VERIFIED: "Verified", REJECTED: "Rejected",
};

function severityName(value: number) {
  return ["", "Low", "Moderate", "High", "Severe", "Critical"][value] ?? "Unknown";
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown date" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function statusClass(status: Status) {
  if (status === "VERIFIED") return "border-(--success)/30 bg-(--success)/10 text-(--success)";
  if (status === "REJECTED") return "border-(--danger)/30 bg-(--danger)/10 text-(--danger)";
  return "border-(--warning)/30 bg-(--warning)/10 text-(--warning)";
}

export default function FieldReportWorkspace() {
  const reduceMotion = useReducedMotion();
  const [reports, setReports] = useState<Report[]>([]);
  const [counts, setCounts] = useState<Counts>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<"ALL" | Status>("ALL");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [editing, setEditing] = useState<Report | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Report | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [promotingId, setPromotingId] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [reportType, setReportType] = useState("FLOODING");
  const [description, setDescription] = useState("");
  const [reporterName, setReporterName] = useState("");
  const [reporterContact, setReporterContact] = useState("");
  const [severity, setSeverity] = useState("3");
  const [location, setLocation] = useState<IncidentLocationValue | null>(null);

  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSeverity, setEditSeverity] = useState("3");
  const [reviewNotes, setReviewNotes] = useState("");

  const loadReports = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await fetch("/api/field-reports", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load field reports.");
      setReports(data.reports ?? []);
      setCounts(data.counts ?? {});
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load field reports.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void loadReports(); }, [loadReports]);

  const visible = useMemo(() => reports.filter((report) => {
    const matchesStatus = filter === "ALL" || report.status === filter;
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || [report.title, report.description, report.locationText, report.city, report.reporterName, report.reportType].some((v) => v?.toLowerCase().includes(q));
    return matchesStatus && matchesSearch;
  }), [reports, filter, search]);

  async function submitReport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    if (!location) { setError("Choose the report location on the map or search for it."); return; }
    setSubmitting(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/field-reports", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title, reportType, description, reporterName: reporterName || null,
          reporterContact: reporterContact || null, severity: Number(severity),
          locationText: location.displayName || [location.city, location.region, location.countryName].filter(Boolean).join(", ") || `${location.latitude}, ${location.longitude}`,
          countryCode: location.countryCode, countryName: location.countryName,
          city: location.city, region: location.region,
          latitude: location.latitude, longitude: location.longitude,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to submit report.");
      setNotice("Field report submitted and added to the review queue.");
      setShowCreate(false); setTitle(""); setDescription(""); setReporterName(""); setReporterContact(""); setSeverity("3"); setLocation(null);
      await loadReports(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to submit report."); }
    finally { setSubmitting(false); }
  }

  async function updateReport(report: Report, changes: Record<string, unknown>, message: string) {
    setBusyId(report.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/field-reports/${report.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to update report.");
      setNotice(message); setEditing(null); await loadReports(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to update report."); }
    finally { setBusyId(null); }
  }

  function beginEdit(report: Report) {
    setEditing(report); setEditTitle(report.title); setEditDescription(report.description);
    setEditSeverity(String(report.severity)); setReviewNotes(report.reviewNotes ?? ""); setError("");
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    await updateReport(editing, { title: editTitle, description: editDescription, severity: Number(editSeverity), reviewNotes: reviewNotes || null }, "Report details updated.");
  }

  async function setStatus(report: Report, status: Status) {
    await updateReport(report, { status }, `Report marked ${status.toLowerCase()}.`);
  }

  async function deleteReport() {
    if (!deleteTarget || busyId) return;
    const target = deleteTarget; setBusyId(target.id); setError("");
    try {
      const response = await fetch(`/api/field-reports/${target.id}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to delete report.");
      setDeleteTarget(null); setNotice("Field report permanently deleted."); await loadReports(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to delete report."); }
    finally { setBusyId(null); }
  }

  async function promote(report: Report) {
    if (report.status !== "VERIFIED" || report.incident) return;
    setPromotingId(report.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/field-reports/${report.id}/promote`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create incident.");
      setNotice(`Created operational incident: ${data.incident.title}.`);
      await loadReports(true);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to create incident."); }
    finally { setPromotingId(null); }
  }

  const transition = reduceMotion ? { duration: 0 } : { duration: 0.18 };

  return (
    <section className="mx-auto w-full max-w-370 space-y-7">
      <AIIncidentTriage />
      <header className="flex flex-col justify-between gap-5 border-b border-(--line) pb-6 md:flex-row md:items-end">
        <div className="max-w-3xl">
          <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-(--text-muted)">Incident intelligence / incoming reports</p>
          <h1 className="text-[clamp(2rem,4vw,3.2rem)] font-semibold leading-[1.05] tracking-[-0.045em] text-(--ink)">Field reports</h1>
          <p className="mt-3 max-w-2xl text-[13px] leading-6 text-(--text-muted)">Collect observations, review their credibility and promote verified reports into operational incidents.</p>
        </div>
        <button type="button" onClick={() => setShowCreate(true)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-(--accent) px-4 text-[12px] font-semibold text-(--accent-contrast) transition-opacity hover:opacity-85"><FilePlus2 size={15}/> Submit field report</button>
      </header>

      {(error || notice) && <div role={error ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-[12px] ${error ? "border-(--danger)/30 bg-(--danger)/8 text-(--danger)" : "border-(--success)/30 bg-(--success)/8 text-(--success)"}`}><AlertTriangle size={15} className="mt-0.5 shrink-0"/><span className="flex-1">{error || notice}</span><button type="button" onClick={() => { setError(""); setNotice(""); }} aria-label="Dismiss message"><X size={14}/></button></div>}

      <div className="grid gap-px overflow-hidden border border-(--line) bg-(--line) sm:grid-cols-3">
        {([ ["Pending review", counts.PENDING ?? 0, Clock3], ["Verified", counts.VERIFIED ?? 0, ShieldCheck], ["Rejected", counts.REJECTED ?? 0, XCircle] ] as const).map(([label, value, Icon]) => <div key={label} className="bg-(--surface) p-4 sm:p-5"><div className="flex items-center justify-between text-[11px] text-(--text-muted)"><span>{label}</span><Icon size={15}/></div><p className="mt-3 font-mono text-3xl font-semibold tracking-tight text-(--ink)">{value}</p></div>)}
      </div>

      <section className="border-y border-(--line)">
        <div className="flex flex-col gap-3 border-b border-(--line) py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter reports">
            {(["ALL", "PENDING", "VERIFIED", "REJECTED"] as const).map((item) => <button key={item} type="button" onClick={() => setFilter(item)} aria-pressed={filter === item} className={`min-h-9 rounded-md px-3 text-[11px] font-semibold transition-colors ${filter === item ? "bg-(--accent) text-(--accent-contrast)" : "text-(--text-muted) hover:bg-(--surface-muted) hover:text-(--ink)"}`}>{item === "ALL" ? "All reports" : statusLabels[item]}</button>)}
          </div>
          <div className="flex items-center gap-2">
            <label className="relative min-w-0 flex-1 sm:w-64"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-(--text-muted)"/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search reports or locations" aria-label="Search reports" className="h-9 w-full rounded-md border border-(--line) bg-(--surface) pl-9 pr-3 text-[11px] text-(--ink) outline-none focus:border-(--focus)"/></label>
            <button type="button" onClick={() => { setRefreshing(true); void loadReports(true); }} disabled={refreshing} className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-(--line) text-(--text-muted) hover:bg-(--surface-muted) disabled:opacity-50" aria-label="Refresh reports"><RefreshCw size={14} className={refreshing ? "animate-spin" : ""}/></button>
          </div>
        </div>

        {loading ? <div className="grid min-h-52 place-items-center text-[12px] text-(--text-muted)"><LoaderCircle size={18} className="animate-spin"/></div> : visible.length === 0 ? <div className="grid justify-items-center px-5 py-16 text-center"><FilePlus2 size={24} className="text-(--text-muted)"/><h2 className="mt-3 text-[14px] font-semibold text-(--ink)">{reports.length ? "No reports match this view" : "No field reports yet"}</h2><p className="mt-1 max-w-md text-[12px] leading-5 text-(--text-muted)">{reports.length ? "Change the filter or search term." : "New reports will appear here for review before they become operational incidents."}</p></div> : <div className="divide-y divide-(--line)">{visible.map((report) => <motion.article key={report.id} layout initial={reduceMotion ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={transition} className="grid gap-4 py-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="wrap-break-word text-[14px] font-semibold text-(--ink)">{report.title}</h2><span className={`inline-flex min-h-6 items-center rounded-md border px-2 text-[9px] font-semibold ${statusClass(report.status)}`}>{statusLabels[report.status]}</span><span className="text-[10px] text-(--text-muted)">{report.reportType.replaceAll("_", " ")}</span></div><p className="mt-2 line-clamp-2 max-w-4xl text-[12px] leading-5 text-(--text-muted)">{report.description}</p><div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-(--text-muted)"><span className="inline-flex items-center gap-1"><MapPin size={11}/>{report.locationText}</span><span>Severity {report.severity} · {severityName(report.severity)}</span><span>{formatDate(report.createdAt)}</span>{report.reporterName && <span>Submitted by {report.reporterName}</span>}{report.incident && <span className="text-(--success)">Linked: {report.incident.title}</span>}</div>{report.reviewNotes && <p className="mt-2 border-l-2 border-(--line-strong) pl-2 text-[11px] text-(--text-muted)">Review: {report.reviewNotes}</p>}</div>
          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            <button type="button" onClick={() => beginEdit(report)} disabled={busyId === report.id} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-(--line) px-3 text-[10px] font-semibold text-(--ink-soft) hover:bg-(--surface-muted) disabled:opacity-50"><Pencil size={12}/> Edit</button>
            {report.status !== "VERIFIED" && <button type="button" onClick={() => void setStatus(report, "VERIFIED")} disabled={busyId === report.id} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-(--success)/35 px-3 text-[10px] font-semibold text-(--success) hover:bg-(--success)/8 disabled:opacity-50"><Check size={12}/> Verify</button>}
            {report.status !== "REJECTED" && <button type="button" onClick={() => void setStatus(report, "REJECTED")} disabled={busyId === report.id} className="inline-flex min-h-9 items-center gap-1.5 rounded-md border border-(--danger)/30 px-3 text-[10px] font-semibold text-(--danger) hover:bg-(--danger)/8 disabled:opacity-50"><X size={12}/> Reject</button>}
            {report.status === "VERIFIED" && !report.incident && <button type="button" onClick={() => void promote(report)} disabled={promotingId === report.id} className="inline-flex min-h-9 items-center gap-1.5 rounded-md bg-(--accent) px-3 text-[10px] font-semibold text-(--accent-contrast) hover:opacity-85 disabled:opacity-50">{promotingId === report.id ? <LoaderCircle size={12} className="animate-spin"/> : <ArrowUpRight size={12}/>} Create incident</button>}
            <button type="button" onClick={() => setDeleteTarget(report)} disabled={busyId === report.id} aria-label={`Delete ${report.title}`} className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-(--line) text-(--text-muted) hover:border-(--danger) hover:text-(--danger) disabled:opacity-50"><Trash2 size={13}/></button>
          </div>
        </motion.article>)}</div>}
      </section>

      <p className="text-[10px] leading-5 text-(--text-muted)">A submitted report is unverified information, not an active incident. Verification is an operator decision. Creating an incident from a report starts geographic discovery but does not automatically dispatch responders.</p>

      <AnimatePresence>
        {showCreate && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-3 sm:p-6" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !submitting) setShowCreate(false); }}><motion.section initial={reduceMotion ? false : { opacity: 0, y: 12, scale: .99 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }} className="max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-(--line) bg-(--surface-raised) p-5 shadow-(--shadow-lg) sm:p-7" role="dialog" aria-modal="true" aria-labelledby="new-field-report-title"><div className="flex items-start justify-between gap-4 border-b border-(--line) pb-4"><div><p className="text-[10px] font-semibold uppercase tracking-[.14em] text-(--text-muted)">Incoming intelligence</p><h2 id="new-field-report-title" className="mt-1 text-xl font-semibold text-(--ink)">Submit field report</h2></div><button type="button" onClick={() => setShowCreate(false)} disabled={submitting} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-md border border-(--line) text-(--text-muted)"><X size={15}/></button></div>
          <form onSubmit={submitReport} className="mt-5 grid gap-5"><div className="grid gap-4 sm:grid-cols-2"><label className="grid gap-1.5 text-[11px] font-semibold text-(--ink-soft)">Report title<input required minLength={4} maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} className="h-10 rounded-md border border-(--line-strong) bg-(--surface) px-3 text-[12px] text-(--ink) outline-none focus:border-(--focus)" placeholder="e.g. Flooding reported near the river"/></label><label className="grid gap-1.5 text-[11px] font-semibold text-(--ink-soft)">Incident type<select value={reportType} onChange={(e) => setReportType(e.target.value)} className="h-10 rounded-md border border-(--line-strong) bg-(--surface) px-3 text-[12px] text-(--ink)">{TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="grid gap-1.5 text-[11px] font-semibold text-(--ink-soft)">Estimated severity<select value={severity} onChange={(e) => setSeverity(e.target.value)} className="h-10 rounded-md border border-(--line-strong) bg-(--surface) px-3 text-[12px] text-(--ink)">{[1,2,3,4,5].map((n) => <option key={n} value={n}>{n} · {severityName(n)}</option>)}</select></label><label className="grid gap-1.5 text-[11px] font-semibold text-(--ink-soft)">Reporter name (optional)<input value={reporterName} onChange={(e) => setReporterName(e.target.value)} maxLength={120} className="h-10 rounded-md border border-(--line-strong) bg-(--surface) px-3 text-[12px] text-(--ink)"/></label><label className="grid gap-1.5 text-[11px] font-semibold text-(--ink-soft) sm:col-span-2">Contact (optional)<input value={reporterContact} onChange={(e) => setReporterContact(e.target.value)} maxLength={180} className="h-10 rounded-md border border-(--line-strong) bg-(--surface) px-3 text-[12px] text-(--ink)"/></label><label className="grid gap-1.5 text-[11px] font-semibold text-(--ink-soft) sm:col-span-2">What happened?<textarea required minLength={20} maxLength={10000} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} className="rounded-md border border-(--line-strong) bg-(--surface) px-3 py-2.5 text-[12px] leading-5 text-(--ink)" placeholder="Describe observed conditions, affected people, damage, source and any uncertainty."/></label></div>
            <div className="border-t border-(--line) pt-4"><div className="mb-3 flex items-center gap-2 text-[12px] font-semibold text-(--ink)"><MapPin size={14}/> Report location</div><IncidentLocationPicker value={location} onChange={setLocation}/></div>
            {error && <p role="alert" className="text-[12px] text-(--danger)">{error}</p>}
            <div className="flex flex-col-reverse justify-end gap-2 border-t border-(--line) pt-4 sm:flex-row"><button type="button" onClick={() => setShowCreate(false)} disabled={submitting} className="min-h-10 rounded-md border border-(--line) px-4 text-[11px] font-semibold text-(--ink-soft)">Cancel</button><button type="submit" disabled={submitting || !location} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-(--accent) px-4 text-[11px] font-semibold text-(--accent-contrast) disabled:opacity-45">{submitting && <LoaderCircle size={13} className="animate-spin"/>}{submitting ? "Submitting…" : "Submit for review"}</button></div>
          </form></motion.section></div>}

        {editing && <div className="fixed inset-0 z-[100] grid place-items-center bg-black/55 p-3" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busyId) setEditing(null); }}><motion.section initial={reduceMotion ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="w-full max-w-2xl rounded-xl border border-(--line) bg-(--surface-raised) p-5 shadow-(--shadow-lg)" role="dialog" aria-modal="true" aria-labelledby="edit-field-report-title"><div className="flex items-center justify-between"><h2 id="edit-field-report-title" className="text-lg font-semibold text-(--ink)">Edit report</h2><button type="button" onClick={() => setEditing(null)} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-md border border-(--line)"><X size={14}/></button></div><form onSubmit={saveEdit} className="mt-4 grid gap-3"><label className="grid gap-1 text-[11px] font-semibold text-(--ink-soft)">Title<input value={editTitle} onChange={(e) => setEditTitle(e.target.value)} required minLength={4} className="h-10 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px] text-(--ink)"/></label><label className="grid gap-1 text-[11px] font-semibold text-(--ink-soft)">Description<textarea value={editDescription} onChange={(e) => setEditDescription(e.target.value)} required minLength={20} rows={5} className="rounded-md border border-(--line) bg-(--surface) px-3 py-2 text-[12px] text-(--ink)"/></label><label className="grid gap-1 text-[11px] font-semibold text-(--ink-soft)">Severity<select value={editSeverity} onChange={(e) => setEditSeverity(e.target.value)} className="h-10 rounded-md border border-(--line) bg-(--surface) px-3 text-[12px] text-(--ink)">{[1,2,3,4,5].map((n) => <option key={n} value={n}>{n} · {severityName(n)}</option>)}</select></label><label className="grid gap-1 text-[11px] font-semibold text-(--ink-soft)">Review notes<textarea value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} rows={3} className="rounded-md border border-(--line) bg-(--surface) px-3 py-2 text-[12px] text-(--ink)"/></label><div className="flex justify-end gap-2 pt-2"><button type="button" onClick={() => setEditing(null)} className="min-h-9 rounded-md border border-(--line) px-3 text-[11px]">Cancel</button><button type="submit" disabled={busyId === editing.id} className="min-h-9 rounded-md bg-(--accent) px-4 text-[11px] font-semibold text-(--accent-contrast) disabled:opacity-50">Save changes</button></div></form></motion.section></div>}

        {deleteTarget && <div className="fixed inset-0 z-[110] grid place-items-center bg-black/55 p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busyId) setDeleteTarget(null); }}><section className="w-full max-w-md rounded-xl border border-(--line) bg-(--surface-raised) p-5 shadow-(--shadow-lg)" role="alertdialog" aria-modal="true" aria-labelledby="delete-field-report-title"><h2 id="delete-field-report-title" className="text-lg font-semibold text-(--ink)">Delete this report?</h2><p className="mt-2 text-[12px] leading-5 text-(--text-muted)">This permanently removes “{deleteTarget.title}” and its report history. It does not delete an incident already created from it.</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setDeleteTarget(null)} disabled={Boolean(busyId)} className="min-h-9 rounded-md border border-(--line) px-3 text-[11px]">Cancel</button><button type="button" onClick={() => void deleteReport()} disabled={Boolean(busyId)} className="min-h-9 rounded-md bg-(--danger) px-3 text-[11px] font-semibold text-white disabled:opacity-50">{busyId ? "Deleting…" : "Delete permanently"}</button></div></section></div>}
      </AnimatePresence>
    </section>
  );
}
