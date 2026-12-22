import { connection } from "next/server";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import AppShell from "@/components/app-shell";
import FieldReportWorkspace from "@/components/reports/field-report-workspace";
import IncidentReports from "@/components/reports/incident-reports";
import { prisma } from "@/lib/prisma";

type Props = { searchParams: Promise<{ incidentId?: string }> };

async function ReportsContent({ searchParams }: Props) {
  await connection();
  const { incidentId } = await searchParams;
  const incident = incidentId
    ? await prisma.incident.findUnique({ where: { id: incidentId }, select: { id: true, title: true } })
    : null;
  if (incidentId && !incident) notFound();

  return (
    <AppShell incidentName={incident?.title ?? null} incidentId={incident?.id ?? null}>
      <div className="k0-page space-y-10">
        <FieldReportWorkspace />
        {incident && (
          <section className="border-t border-(--line) pt-8">
            <IncidentReports incidentId={incident.id} />
          </section>
        )}
      </div>
    </AppShell>
  );
}

function ReportsFallback() {
  return (
    <AppShell>
      <div className="k0-page space-y-5" aria-busy="true">
        <div className="h-9 w-64 animate-pulse rounded bg-(--surface-muted)" />
        <div className="h-24 animate-pulse rounded-xl border border-(--line) bg-(--surface)" />
        <div className="h-64 animate-pulse rounded-xl border border-(--line) bg-(--surface)" />
      </div>
    </AppShell>
  );
}

export default function ReportsPage(props: Props) {
  return <Suspense fallback={<ReportsFallback />}><ReportsContent searchParams={props.searchParams} /></Suspense>;
}
