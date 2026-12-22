"use client";

import { useState } from "react";
import { Copy, ExternalLink, LoaderCircle, Radio, ShieldCheck } from "lucide-react";

type CreatedSession = {
  sharePath: string;
  viewerPath: string;
  expiresAt: string;
  notice: string;
};

export default function TrackingShareButton({ assignmentId }: { assignmentId: string }) {
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<CreatedSession | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  async function createSession() {
    if (busy) return;
    setBusy(true); setError(""); setCopied("");
    try {
      const response = await fetch("/api/tracking/sessions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ assignmentId }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create tracking link.");
      setSession(data as CreatedSession);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create tracking link.");
    } finally {
      setBusy(false);
    }
  }

  async function copyPath(path: string, label: string) {
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(`${label} copied.`);
    } catch {
      setError("Clipboard access was denied. Open the link and copy it from the browser address bar.");
    }
  }

  return (
    <div className="mt-2 rounded-lg border border-(--line) bg-(--surface) p-3">
      {!session ? (
        <button type="button" onClick={() => void createSession()} disabled={busy} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-(--line) px-3 text-[11px] font-semibold text-(--ink) hover:bg-(--surface-muted) disabled:opacity-50">
          {busy ? <LoaderCircle size={13} className="animate-spin" /> : <Radio size={13} />}
          {busy ? "Creating tracking link…" : "Create live tracking link"}
        </button>
      ) : (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-[11px] font-semibold text-(--success)"><ShieldCheck size={14} /> Tracking session created · expires {new Date(session.expiresAt).toLocaleString()}</p>
          <p className="text-[10px] leading-4 text-(--text-muted)">Share the traveller link with the person carrying the device. They must open it and explicitly start location sharing. Keep the monitor link private.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void copyPath(session.sharePath, "Traveller link")} className="inline-flex min-h-9 items-center gap-2 rounded-md bg-(--accent) px-3 text-[11px] font-semibold text-(--accent-contrast)"><Copy size={12} />Copy traveller link</button>
            <a href={session.viewerPath} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-2 rounded-md border border-(--line) px-3 text-[11px] font-semibold text-(--ink)"><ExternalLink size={12} />Open monitor</a>
            <button type="button" onClick={() => void copyPath(session.viewerPath, "Monitor link")} className="inline-flex min-h-9 items-center gap-2 rounded-md border border-(--line) px-3 text-[11px] font-semibold text-(--ink)"><Copy size={12} />Copy monitor link</button>
          </div>
          {copied && <p role="status" className="text-[10px] text-(--success)">{copied}</p>}
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-[10px] text-(--danger)">{error}</p>}
    </div>
  );
}
