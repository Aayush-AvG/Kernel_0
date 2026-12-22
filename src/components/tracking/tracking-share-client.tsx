"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, LoaderCircle, MapPin, Square } from "lucide-react";

export default function TrackingShareClient({ token }: { token: string }) {
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("Location sharing is off. Nothing is sent until you press Start sharing.");
  const [lastSent, setLastSent] = useState<string | null>(null);
  const watchId = useRef<number | null>(null);
  const lastSentAt = useRef(0);
  const lastAttemptAt = useRef(0);

  useEffect(() => () => { if (watchId.current !== null && "geolocation" in navigator) navigator.geolocation.clearWatch(watchId.current); }, []);

  async function stopSharing() {
    if (watchId.current !== null && "geolocation" in navigator) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null; setActive(false); setBusy(true);
    try {
      const response = await fetch(`/api/tracking/${encodeURIComponent(token)}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Server could not stop the tracking session.");
      setNotice("Location sharing stopped. This tracking link is no longer active.");
    } catch {
      setNotice("Location sharing stopped on this device. The server could not confirm that the tracking session was closed.");
    }
    finally { setBusy(false); }
  }

  function startSharing() {
    setError("");
    if (!navigator.geolocation) { setError("This browser does not support location sharing."); return; }
    lastSentAt.current = 0;
    lastAttemptAt.current = 0;
    setActive(true); setNotice("Waiting for a fresh device location. Keep this page open while sharing.");
    watchId.current = navigator.geolocation.watchPosition(async (position) => {
      const now = Date.now();
      const point = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      // Cap updates to one request every five seconds, including failures.
      if (now - lastAttemptAt.current < 5000) return;
      lastAttemptAt.current = now;
      try {
        const response = await fetch(`/api/tracking/${encodeURIComponent(token)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...point, accuracyMeters: position.coords.accuracy }) });
        const data = await response.json();
        if (!response.ok) {
          if (response.status === 410) {
            if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
            watchId.current = null;
            setActive(false);
            setNotice("This tracking session is no longer active. Location sharing has stopped.");
          }
          throw new Error(data.error || "Location update was rejected.");
        }
        lastSentAt.current = now; setLastSent(new Date().toLocaleTimeString()); setNotice(`Sharing location. Last update sent at ${new Date().toLocaleTimeString()}.`);
      } catch (err) { setError(err instanceof Error ? err.message : "Unable to share location."); }
    }, (geoError) => {
      setError(geoError.code === geoError.PERMISSION_DENIED ? "Location permission was denied. Enable it in browser settings and start sharing again." : "Unable to obtain a location fix. Move to an area with better location reception and retry.");
      if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null; setActive(false);
    }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 20000 });
  }

  return <main className="mx-auto flex min-h-screen w-full max-w-2xl items-center px-4 py-10"><section className="w-full rounded-xl border border-(--line) bg-(--surface) p-6 shadow-(--shadow-md)"><p className="text-[10px] font-semibold uppercase tracking-widest text-(--text-muted)">Kernel0 · location sharing</p><h1 className="mt-2 text-2xl font-semibold text-(--ink)">Share your route location</h1><p className="mt-2 text-sm leading-6 text-(--text-muted)">Your live coordinates will be visible to anyone who has the tracking viewer link. Sharing is voluntary and remains off until you start it. The session expires automatically after eight hours.</p><div className="mt-5 rounded-lg border border-(--line) bg-(--surface-subtle) p-4"><div className="flex items-center gap-2 text-sm font-semibold text-(--ink)"><MapPin size={16} />Location permission</div><p className="mt-1 text-xs text-(--text-muted)">Your browser will ask for location access after you start. You can stop sharing at any time.</p></div>{error && <p role="alert" className="mt-4 flex gap-2 rounded-lg border border-(--danger)/30 bg-(--danger)/10 p-3 text-xs text-(--danger)"><AlertTriangle size={15} />{error}</p>}<p role="status" className="mt-4 text-xs text-(--text-muted)">{notice}</p><div className="mt-5 flex flex-wrap gap-2">{!active ? <button type="button" onClick={startSharing} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-(--accent) px-4 text-sm font-semibold text-(--accent-contrast) disabled:opacity-50"><MapPin size={15} />Start sharing my location</button> : <button type="button" onClick={() => void stopSharing()} disabled={busy} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-(--danger) px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Square size={14} />}Stop sharing</button>}</div>{lastSent && <p className="mt-4 flex items-center gap-2 text-xs text-(--success)"><CheckCircle2 size={14} />Last location sent: {lastSent}</p>}<p className="mt-6 text-[10px] leading-5 text-(--text-muted)">Do not share this link on public channels. If you did not expect this request, close the page. Kernel0 is a prototype without account-based identity verification; the unguessable link acts as the access credential.</p></section></main>;
}
