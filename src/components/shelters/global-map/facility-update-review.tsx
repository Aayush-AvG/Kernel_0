"use client";

import { useState } from "react";
import { Check, KeyRound, LoaderCircle, RefreshCw, X } from "lucide-react";

type Suggestion = {
  id: string;
  sourceRef: string;
  facilityName: string;
  suggestedCapacity: number | null;
  suggestedOpeningHours: string | null;
  suggestedPhone: string | null;
  suggestedStatus: string | null;
  notes: string;
  contributorName: string | null;
  createdAt: string;
};

export default function FacilityUpdateReview() {
  const [key, setKey] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  async function load() {
    if (!key.trim()) { setError("Enter the facility review key configured by the operator."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/global-shelters/updates", { cache: "no-store", headers: { "x-facility-review-key": key } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load suggestions.");
      setSuggestions(data.suggestions ?? []);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to load suggestions."); }
    finally { setBusy(false); }
  }

  async function decide(item: Suggestion, status: "APPROVED" | "REJECTED") {
    if (busyId) return;
    setBusyId(item.id); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/global-shelters/updates/${item.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json", "x-facility-review-key": key },
        body: JSON.stringify({ status, reviewNote: reviewNote.trim() || null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to record review decision.");
      setSuggestions((items) => items.filter((suggestion) => suggestion.id !== item.id));
      setReviewNote("");
      setNotice(`${item.facilityName} ${status.toLowerCase()}.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to review suggestion."); }
    finally { setBusyId(null); }
  }

  return (
    <section className="mx-auto w-full max-w-5xl space-y-5">
      <header className="border-b border-(--line) pb-5">
        <p className="text-[10px] font-semibold uppercase tracking-widest text-(--text-muted)">Global facility registry</p>
        <h1 className="mt-2 text-2xl font-semibold text-(--ink)">Community update review</h1>
        <p className="mt-1 max-w-2xl text-sm leading-6 text-(--text-muted)">Review visitor-submitted capacity, hours, contact and status updates before they appear on the global map.</p>
      </header>
      <div className="rounded-xl border border-(--line) bg-(--surface) p-4">
        <label className="block text-xs font-semibold text-(--ink)">Facility review key<input type="password" autoComplete="off" value={key} onChange={(event) => setKey(event.target.value)} placeholder="Enter FACILITY_REVIEW_KEY" className="mt-1.5 h-11 w-full rounded-lg border border-(--line) bg-(--surface) px-3 text-sm" /></label>
        <button type="button" onClick={() => void load()} disabled={busy || !key.trim()} className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-lg bg-(--accent) px-4 text-xs font-semibold text-(--accent-contrast) disabled:opacity-50">{busy ? <LoaderCircle size={14} className="animate-spin" /> : <KeyRound size={14} />}Load pending updates</button>
      </div>
      {error && <p role="alert" className="rounded-lg border border-(--danger)/30 bg-(--danger)/10 p-3 text-xs text-(--danger)">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-(--success)/30 bg-(--success)/10 p-3 text-xs text-(--success)">{notice}</p>}
      <div className="space-y-3">
        {suggestions.map((item) => (
          <article key={item.id} className="space-y-3 rounded-xl border border-(--line) bg-(--surface) p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-sm font-semibold text-(--ink)">{item.facilityName}</h2><p className="mt-1 font-mono text-[10px] text-(--text-muted)">{item.sourceRef} · {new Date(item.createdAt).toLocaleString()}</p></div><span className="rounded-md border border-(--warning)/30 px-2 py-1 text-[10px] text-(--warning)">PENDING</span></div>
            <div className="grid gap-2 text-xs text-(--text-muted) sm:grid-cols-2"><p>Suggested capacity: <strong className="text-(--ink)">{item.suggestedCapacity ?? "Not supplied"}</strong></p><p>Status: <strong className="text-(--ink)">{item.suggestedStatus ?? "Not supplied"}</strong></p><p>Hours: <strong className="text-(--ink)">{item.suggestedOpeningHours || "Not supplied"}</strong></p><p>Phone: <strong className="text-(--ink)">{item.suggestedPhone || "Not supplied"}</strong></p><p>Contributor: <strong className="text-(--ink)">{item.contributorName || "Anonymous"}</strong></p></div>
            <p className="rounded-lg bg-(--surface-subtle) p-3 text-xs leading-5 text-(--ink-soft)">{item.notes}</p>
            <label className="block text-[11px] font-medium text-(--text-muted)">Review note (optional)<input value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} maxLength={500} className="mt-1 h-9 w-full rounded-md border border-(--line) bg-(--surface) px-2 text-xs" placeholder="Record what was checked" /></label>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void decide(item, "APPROVED")} disabled={busyId !== null || !key.trim()} className="inline-flex min-h-9 items-center gap-2 rounded-md bg-(--success) px-3 text-xs font-semibold text-white disabled:opacity-50">{busyId === item.id ? <LoaderCircle size={13} className="animate-spin" /> : <Check size={13} />}Approve update</button><button type="button" onClick={() => void decide(item, "REJECTED")} disabled={busyId !== null || !key.trim()} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-(--danger)/30 px-3 text-xs font-semibold text-(--danger) disabled:opacity-50"><X size={13} />Reject</button></div>
          </article>
        ))}
        {suggestions.length === 0 && !busy && <div className="rounded-xl border border-dashed border-(--line-strong) p-8 text-center"><RefreshCw className="mx-auto text-(--text-muted)" size={20} /><p className="mt-2 text-sm font-semibold text-(--ink)">No pending updates loaded</p><p className="mt-1 text-xs text-(--text-muted)">Enter the review key and load suggestions.</p></div>}
      </div>
      <p className="text-[10px] leading-5 text-(--text-muted)">Approval publishes the suggestion as community-reported information. It does not make the facility an incident shelter or certify its safety, capacity or availability.</p>
    </section>
  );
}
