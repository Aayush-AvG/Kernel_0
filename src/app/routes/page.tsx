import { Suspense } from "react";
import AppShell from "@/components/app-shell";
import PublicRoutePlanner from "@/components/routes/public-route-planner";

type RoutesPageProps = {
  searchParams: Promise<{
    destinationLat?: string;
    destinationLon?: string;
    destinationName?: string;
  }>;
};

function RoutePlannerFallback() {
  return (
    <div className="mx-auto w-full max-w-295 space-y-4" aria-busy="true">
      <div className="h-9 w-72 max-w-full animate-pulse rounded bg-(--surface-muted)" />
      <div className="h-36 rounded-xl border border-(--line) bg-(--surface)" />
      <div className="h-105 rounded-xl border border-(--line) bg-(--surface-muted)" />
    </div>
  );
}

async function RoutesPageContent({ searchParams }: RoutesPageProps) {
  const params = await searchParams;
  const latitude = Number(params.destinationLat);
  const longitude = Number(params.destinationLon);

  const initialDestination =
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
      ? {
          latitude,
          longitude,
          name: (params.destinationName ?? "Selected facility").slice(0, 180),
        }
      : null;

  return <PublicRoutePlanner initialDestination={initialDestination} />;
}

export default function RoutesPage(props: RoutesPageProps) {
  return (
    <AppShell>
      <main className="k0-page mx-auto w-full max-w-330 space-y-6 pb-10">
        <Suspense fallback={<RoutePlannerFallback />}>
          <RoutesPageContent searchParams={props.searchParams} />
        </Suspense>
      </main>
    </AppShell>
  );
}
