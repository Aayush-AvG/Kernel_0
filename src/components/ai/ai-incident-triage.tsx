"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, BrainCircuit, CheckCircle2, LoaderCircle, MapPin, Route, ShieldCheck } from "lucide-react";
import type { TriageMapPoint } from "@/components/ai/triage-route-map";

const TriageRouteMap = dynamic(() => import("@/components/ai/triage-route-map"), { ssr: false, loading: () => <div className="h-80 animate-pulse rounded-xl bg-(--surface-muted)" /> });

type IncidentOption = { id: string; title: string; status: string; latitude: number | null; longitude: number | null };
type Place = { id: string; displayName: string; latitude: number; longitude: number; city: string | null; region: string | null; countryName: string | null };
type Recommendation = { rank: number; shelter: { id: string; name: string; facilityType: string; latitude: number; longitude: number; capacity: number; occupied: number; remainingCapacity: number }; people: number; estimatedTravelMinutes: number; routeNodeIds: string[]; routePoints: TriageMapPoint[] };
type Analysis = {
  model: string;
  draft: { summary: string; incidentType: string; locationText: string | null; severityEstimate: number; severityReason: string; affectedPeopleEstimate: number | null; hazards: string[]; supportNeeds: string[]; evidencePhrases: string[]; uncertainties: string[]; confidence: "LOW" | "MEDIUM" | "HIGH" };
  incident: { id: string; title: string };
  planning: { status: string; planningPeople?: number; originNode?: { id: string; name: string; latitude: number; longitude: number; distanceFromReportMeters: number }; unassigned?: boolean; message?: string; note?: string };
  routeOrigin: { latitude: number; longitude: number; label: string };
  recommendations: Recommendation[];
};

const reportTypeOptions = ["FLOODING", "EARTHQUAKE", "LANDSLIDE", "FIRE", "SEVERE_WEATHER", "INFRASTRUCTURE_FAILURE", "HAZARDOUS_MATERIAL", "OTHER"];

export default function AIIncidentTriage() {
  const [incidents, setIncidents] = useState<IncidentOption[]>([]);
  const [incidentId, setIncidentId] = useState("");
  const [reportText, setReportText] = useState("");
  const [locationQuery, setLocationQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<Place[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [planningPeople, setPlanningPeople] = useState("");
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [selectedRecommendation, setSelectedRecommendation] = useState(0);
  const [loadingIncidents, setLoadingIncidents] = useState(true);
  const [searchingPlace, setSearchingPlace] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [creatingRequest, setCreatingRequest] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/incidents", { cache: "no-store" }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load incidents.");
      if (active) {
        const options = (data.incidents ?? []).filter((item: IncidentOption) => item.status !== "RESOLVED");
        setIncidents(options);
        if (options[0]) setIncidentId(options[0].id);
      }
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : "Unable to load incidents."); }).finally(() => { if (active) setLoadingIncidents(false); });
    return () => { active = false; };
  }, []);

  async function searchLocation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = locationQuery.trim();
    if (q.length < 2) return setError("Enter a location to search.");
    setSearchingPlace(true); setError(""); setPlace(null); setPlaceResults([]); setAnalysis(null);
    try {
      const response = await fetch(`/api/geography/search?q=${encodeURIComponent(q)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Location search failed.");
      setPlaceResults(data.results ?? []);
    } catch (err) { setError(err instanceof Error ? err.message : "Location search failed."); }
    finally { setSearchingPlace(false); }
  }

  async function analyse() {
    const people = Number(planningPeople);
    if (!incidentId) return setError("Select an active incident first.");
    if (!place) return setError("Select the reported location from search results.");
    if (reportText.trim().length < 20) return setError("Enter at least 20 characters of field report text.");
    if (!Number.isInteger(people) || people < 1 || people > 100000) return setError("Enter the operator-confirmed group size for route planning.");
    setAnalysing(true); setError(""); setNotice(""); setAnalysis(null);
    try {
      const response = await fetch("/api/ai/triage-report", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ incidentId, reportText, locationText: place.displayName, latitude: place.latitude, longitude: place.longitude, planningPeople: people }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "AI triage failed.");
      setAnalysis(data as Analysis); setSelectedRecommendation(0);
    } catch (err) { setError(err instanceof Error ? err.message : "AI triage failed."); }
    finally { setAnalysing(false); }
  }

  const selected = analysis?.recommendations[selectedRecommendation] ?? analysis?.recommendations[0] ?? null;
  const incidentTitle = useMemo(() => incidents.find((item) => item.id === incidentId)?.title ?? "Selected incident", [incidents, incidentId]);

  async function saveFieldReport() {
    if (!analysis || !place || saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const title = analysis.draft.summary.slice(0, 140);
      const response = await fetch("/api/field-reports", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ incidentId: analysis.incident.id, title, reportType: reportTypeOptions.includes(analysis.draft.incidentType) ? analysis.draft.incidentType : "OTHER", description: reportText, locationText: place.displayName, latitude: place.latitude, longitude: place.longitude, city: place.city, region: place.region, countryName: place.countryName, severity: analysis.draft.severityEstimate }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save field report.");
      setNotice(`Field report saved for operator review (${data.report.id}).`);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save field report."); }
    finally { setSaving(false); }
  }

  async function createEvacuationRequest() {
    if (!analysis?.planning.originNode || !selected || creatingRequest) return;
    setCreatingRequest(true); setError(""); setNotice("");
    try {
      const people = Number(planningPeople);
      const response = await fetch("/api/evacuation-requests", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ incidentId: analysis.incident.id, originNodeId: analysis.planning.originNode.id, people, priority: analysis.draft.severityEstimate }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to create evacuation request.");
      setNotice(data.replanWarning ? "Request created, but allocation needs operator retry." : "Evacuation request created and deterministic plan recalculated. Review the assignment before dispatch.");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to create evacuation request."); }
    finally { setCreatingRequest(false); }
  }

  return (
    <section className="overflow-hidden rounded-xl border border-(--line) bg-(--surface)">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-(--line) p-5">
        <div className="flex gap-3">
          <span className="grid size-10 place-items-center rounded-lg border border-(--line) bg-(--surface-subtle)"><BrainCircuit size={19} /></span>
          <div><p className="text-[11px] font-semibold uppercase tracking-[.12em] text-(--text-muted)">AI-assisted incident intake</p><h2 className="mt-1 text-lg font-semibold text-(--ink)">Analyse, plan and review</h2><p className="mt-1 max-w-2xl text-xs leading-5 text-(--text-muted)">Gemini extracts report details. Kernel0's routing engine—not AI—calculates reachable, verified destinations. Nothing is dispatched automatically.</p></div>
        </div>
        <span className="rounded-md border border-(--line) px-2.5 py-1 text-[10px] font-semibold text-(--text-muted)">Gemini 3.5 Flash-Lite</span>
      </div>

      
      <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,.8fr)]">
        <div className="space-y-4">
          <label className="block text-xs font-semibold text-(--ink)">Incident workspace<select value={incidentId} onChange={(event) => { setIncidentId(event.target.value); setAnalysis(null); }} disabled={loadingIncidents} className="mt-1.5 h-11 w-full rounded-lg border border-(--line) bg-(--surface) px-3 text-sm"><option value="">Select incident</option>{incidents.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.status}</option>)}</select></label>
          <label className="block text-xs font-semibold text-(--ink)">Field report / radio transcription<textarea value={reportText} onChange={(event) => { setReportText(event.target.value); setAnalysis(null); }} rows={6} maxLength={12000} placeholder="Describe what was observed, what is affected, hazards, access problems and any known support needs…" className="mt-1.5 w-full resize-y rounded-lg border border-(--line) bg-(--surface) p-3 text-sm leading-6 outline-none focus:border-(--focus)" /></label>
          <form onSubmit={searchLocation} className="space-y-2">
            <label className="block text-xs font-semibold text-(--ink)">Reported location (must be selected; AI cannot geocode itself)<div className="mt-1.5 flex gap-2"><input value={locationQuery} onChange={(event) => { setLocationQuery(event.target.value); setPlace(null); setAnalysis(null); }} placeholder="Search village, ward, road or landmark" className="h-11 min-w-0 flex-1 rounded-lg border border-(--line) bg-(--surface) px-3 text-sm" /><button type="submit" disabled={searchingPlace} className="inline-flex h-11 items-center gap-2 rounded-lg border border-(--line) px-3 text-xs font-semibold disabled:opacity-50">{searchingPlace ? <LoaderCircle className="animate-spin" size={15} /> : <MapPin size={15} />}Search</button></div></label>
            {placeResults.length > 0 && <div className="max-h-40 overflow-auto rounded-lg border border-(--line)">{placeResults.map((result) => <button key={result.id} type="button" onClick={() => { setPlace(result); setLocationQuery(result.displayName); setPlaceResults([]); setAnalysis(null); }} className="block w-full border-b border-(--line) px-3 py-2.5 text-left text-xs last:border-0 hover:bg-(--surface-subtle)"><strong className="block text-(--ink)">{result.displayName}</strong><span className="text-(--text-muted)">{result.latitude.toFixed(5)}, {result.longitude.toFixed(5)}</span></button>)}</div>}
            {place && <p className="text-xs text-(--success)">Selected: {place.displayName}</p>}
          </form>
          <label className="block text-xs font-semibold text-(--ink)">People to plan for (operator-confirmed)<input type="number" min={1} max={100000} step={1} required value={planningPeople} onChange={(event) => { setPlanningPeople(event.target.value); setAnalysis(null); }} placeholder="Enter confirmed group size" className="mt-1.5 h-11 w-full rounded-lg border border-(--line) bg-(--surface) px-3 text-sm" /><span className="mt-1 block font-normal text-(--text-muted)">AI's affected-person estimate is not used as a dispatch count. Enter a count you have confirmed.</span></label>
          <button type="button" onClick={() => void analyse()} disabled={analysing || !incidentId || !place || reportText.trim().length < 20} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-(--accent) px-4 text-sm font-semibold text-(--accent-contrast) disabled:opacity-50">{analysing ? <LoaderCircle size={16} className="animate-spin" /> : <Activity size={16} />}Analyse report and calculate routes</button>
        </div>

        <div className="space-y-3">
          {!analysis && <div className="flex min-h-64 flex-col items-center justify-center rounded-lg border border-dashed border-(--line-strong) p-6 text-center"><ShieldCheck size={27} className="text-(--text-muted)" /><p className="mt-3 text-sm font-semibold text-(--ink)">Recommendations appear here</p><p className="mt-1 text-xs leading-5 text-(--text-muted)">Select an incident and verified report location, add the confirmed group size, then run analysis.</p></div>}
          {analysis && <>
            <div className="rounded-lg border border-(--line) bg-(--surface-subtle) p-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-[10px] font-semibold uppercase tracking-wider text-(--text-muted)">Draft extraction</span><span className="text-[10px] text-(--text-muted)">{analysis.model} · {analysis.draft.confidence} confidence</span></div><p className="mt-2 text-sm font-semibold text-(--ink)">{analysis.draft.summary}</p><p className="mt-2 text-xs leading-5 text-(--text-muted)">{analysis.draft.severityReason}</p><div className="mt-3 flex flex-wrap gap-2"><span className="rounded-md border border-(--line) px-2 py-1 text-[10px]">{analysis.draft.incidentType.replaceAll("_", " ")}</span><span className="rounded-md border border-(--line) px-2 py-1 text-[10px]">Severity {analysis.draft.severityEstimate}/5</span><span className="rounded-md border border-(--line) px-2 py-1 text-[10px]">AI people estimate: {analysis.draft.affectedPeopleEstimate ?? "Unknown"}</span></div></div>
            {analysis.draft.uncertainties.length > 0 && <div className="rounded-lg border border-amber-300/60 bg-amber-50/60 p-3 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-200"><strong>Uncertainties to verify</strong><ul className="mt-1 list-disc pl-4">{analysis.draft.uncertainties.map((item, i) => <li key={i}>{item}</li>)}</ul></div>}
            {analysis.recommendations.length > 0 ? <>
              <div><div className="mb-2 flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-(--ink)">Deterministic destination plan</h3><span className="text-[10px] text-(--text-muted)">{incidentTitle}</span></div><div className="space-y-2">{analysis.recommendations.map((item, index) => <button type="button" key={item.shelter.id} onClick={() => setSelectedRecommendation(index)} className={`w-full rounded-lg border p-3 text-left ${selectedRecommendation === index ? "border-(--accent) bg-(--surface-subtle)" : "border-(--line)"}`}><div className="flex items-center justify-between gap-2"><strong className="text-xs text-(--ink)">{item.rank}. {item.shelter.name}</strong><span className="text-[10px] text-(--text-muted)">{item.estimatedTravelMinutes.toFixed(1)} min</span></div><p className="mt-1 text-[10px] text-(--text-muted)">{item.shelter.facilityType} · {item.people} of {analysis.planning.planningPeople} planned people · {item.shelter.remainingCapacity} remaining before this preview</p></button>)}</div></div>
              {selected && <TriageRouteMap origin={analysis.routeOrigin} routePoints={selected.routePoints} destination={{ latitude: selected.shelter.latitude, longitude: selected.shelter.longitude, name: selected.shelter.name }} />}
            </> : <div className="rounded-lg border border-amber-300/60 bg-amber-50/50 p-3 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-200"><AlertTriangle size={15} className="mb-1" />No verified, available shelter can currently be reached from the selected report location. Do not treat unverified map candidates as confirmed evacuation destinations.</div>}
            <p className="text-[10px] leading-4 text-(--text-muted)">Preview only. The routing engine considered open road edges and verified, available incident shelters. Review road conditions and facility status before dispatch.</p>
            <div className="flex flex-wrap gap-2"><button type="button" onClick={() => void saveFieldReport()} disabled={saving} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-(--line) px-3 text-xs font-semibold disabled:opacity-50">{saving ? <LoaderCircle size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}Save reviewed report</button><button type="button" onClick={() => void createEvacuationRequest()} disabled={creatingRequest || !analysis.planning.originNode || !selected} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-(--accent) px-3 text-xs font-semibold text-(--accent-contrast) disabled:opacity-50">{creatingRequest ? <LoaderCircle size={14} className="animate-spin" /> : <Route size={14} />}Create request and replan</button></div>
          </>}
        </div>
      </div>
      {error && <div role="alert" className="mx-5 mb-4 rounded-lg border border-(--danger)/30 bg-(--danger)/10 p-3 text-xs text-(--danger)">{error}</div>}
      {notice && <div role="status" className="mx-5 mb-4 rounded-lg border border-(--success)/30 bg-(--success)/10 p-3 text-xs text-(--success)">{notice}</div>}
    </section>
  );
}
