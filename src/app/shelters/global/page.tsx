import Link from "next/link";
import { ArrowLeft, Map } from "lucide-react";
import AppShell from "@/components/app-shell";
import GlobalShelterMap from "@/components/shelters/global-map/global-shelter-map";

export default function GlobalSheltersPage() {
  return (
    <AppShell>
      <main className="k0-page mx-auto w-full max-w-400 space-y-6 pb-10">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-(--line) pb-5">
          <div><Link href="/shelters" className="mb-3 inline-flex min-h-9 items-center gap-2 text-xs font-semibold text-(--text-muted) hover:text-(--ink)"><ArrowLeft size={14} /> Back to shelter finder</Link><div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-(--text-muted)"><Map size={14} /> Global facility registry</div><h1 className="mt-2 text-2xl font-semibold tracking-tight text-(--ink) sm:text-3xl">Global shelters & healthcare map</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-(--text-muted)">Explore mapped shelters, hospitals, clinics, health posts and community facilities around the world.</p></div>
        </header>
        <GlobalShelterMap />
      </main>
    </AppShell>
  );
}
