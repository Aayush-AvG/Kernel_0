"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, LoaderCircle, RadioTower } from "lucide-react";
import TrackingMap from "@/components/tracking/tracking-map";
import type { TrackingMapPoint } from "./tracking-map-client";

type TrackingPayload = {
  status: "ACTIVE" | "STOPPED" | "EXPIRED";
  expiresAt: string;
  lastLocation: { latitude: number; longitude: number; accuracyMeters: number | null; lastSeenAt: string | null } | null;
  route: TrackingMapPoint[];
  origin: TrackingMapPoint;
  destination: TrackingMapPoint;
  people: number;
  assignmentStatus: string;
};

export default function TrackingViewerClient({ token }: { token: string }) {
  const [data, setData] = useState<TrackingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastRefresh, setLastRefresh] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const response = await fetch(`/api/tracking/${encodeURIComponent(token)}`, { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Unable to load tracking data.");
        if (!active) return;
        setData(result as TrackingPayload); setError(""); setLastRefresh(new Date().toLocaleTimeString()); setLoading(false);
        if (result.status === "ACTIVE") timer = setTimeout(load, 5000);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Unable to load tracking data.");
        setLoading(false);
        timer = setTimeout(load, 10000);
      }
    };
    void load();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [token]);

  if (loading) return <main className="mx-auto grid min-h-screen max-w-5xl place-items-center p-6"><p className="flex items-center gap-2 text-sm text-(--text-muted)"><LoaderCircle size={16} className="animate-spin" />Loading route tracking…</p></main>;

  if (!data) return <main className="mx-auto max-w-3xl p-6"><div role="alert" className="rounded-xl border border-(--danger)/30 bg-(--danger)/10 p-4 text-sm text-(--danger)"><AlertTriangle size={16} className="mr-2 inline" />{error || "Tracking data is unavailable."}</div></main>;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-5 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-(--line) pb-5">
        <div><p className="text-[10px] font-semibold uppercase tracking-widest text-(--text-muted)">Kernel0 · live route monitor</p><h1 className="mt-2 text-2xl font-semibold text-(--ink)">Evacuation route tracking</h1><p className="mt-1 text-sm text-(--text-muted)">{data.origin.name} → {data.destination.name} · {data.people.toLocaleString()} people</p></div>
        <span className={`inline-flex min-h-8 items-center gap-2 rounded-md border px-3 text-xs font-semibold ${data.status === "ACTIVE" ? "border-(--success)/30 text-(--success)" : "border-(--line) text-(--text-muted)"}`}>{data.status === "ACTIVE" ? <RadioTower size={14} /> : <Clock3 size={14} />}{data.status}</span>
      </header>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-(--line) bg-(--surface) p-3"><p className="text-[10px] uppercase text-(--text-muted)">Latest shared fix</p><p className="mt-1 text-sm font-semibold text-(--ink)">{data.lastLocation?.lastSeenAt ? new Date(data.lastLocation.lastSeenAt).toLocaleTimeString() : "No location shared yet"}</p></div>
        <div className="rounded-lg border border-(--line) bg-(--surface) p-3"><p className="text-[10px] uppercase text-(--text-muted)">Reported accuracy</p><p className="mt-1 text-sm font-semibold text-(--ink)">{data.lastLocation?.accuracyMeters != null ? `±${Math.round(data.lastLocation.accuracyMeters)} m` : "Unavailable"}</p></div>
        <div className="rounded-lg border border-(--line) bg-(--surface) p-3"><p className="text-[10px] uppercase text-(--text-muted)">Link expiry</p><p className="mt-1 text-sm font-semibold text-(--ink)">{new Date(data.expiresAt).toLocaleString()}</p></div>
      </div>
      <TrackingMap route={data.route} origin={data.origin} destination={data.destination} current={data.lastLocation ? { latitude: data.lastLocation.latitude, longitude: data.lastLocation.longitude, accuracyMeters: data.lastLocation.accuracyMeters } : null} />
      <p className="text-[11px] text-(--text-muted)">{data.status === "ACTIVE" ? "This monitor refreshes every five seconds while the session is active." : "This tracking session is no longer active. The last received position is shown for context."} {lastRefresh ? `Last checked ${lastRefresh}.` : ""}</p>
      {data.status === "ACTIVE" && data.lastLocation?.lastSeenAt && Date.now() - new Date(data.lastLocation.lastSeenAt).getTime() > 30000 && <p role="status" className="rounded-lg border border-(--warning)/30 bg-(--warning)/10 p-3 text-xs text-(--text-muted)">No location update has arrived for over 30 seconds. The traveller may have lost signal, closed the sharing page, or stopped GPS sharing. The marker is the last reported position, not a confirmed current location.</p>}
      {error && <p role="alert" className="text-xs text-(--danger)">{error}</p>}
      <p className="flex items-start gap-2 rounded-lg border border-(--warning)/30 bg-(--warning)/10 p-3 text-xs leading-5 text-(--text-muted)"><AlertTriangle size={15} className="mt-0.5 shrink-0" />This prototype uses a private bearer URL as the viewer credential. Anyone with the monitor link can see the latest shared coordinates. Do not post the link publicly.</p>
      <p className="flex items-center gap-2 text-[10px] text-(--text-muted)"><CheckCircle2 size={13} />Location is only updated after the traveller starts sharing on the separate consent page.</p>
    </main>
  );
}
