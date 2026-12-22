import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import AppShell from "@/components/app-shell";
import RoadOperations from "@/components/roads/road-operations";
import { prisma } from "@/lib/prisma";

export default async function RoadsPage({ searchParams }: { searchParams: Promise<{ incidentId?: string }> }) {
  await connection();
  const { incidentId } = await searchParams;
  if (!incidentId) redirect("/");
  const incident = await prisma.incident.findUnique({ where: { id: incidentId }, select: { id: true, title: true } });
  if (!incident) notFound();
  return <AppShell incidentName={incident.title} incidentId={incident.id}><div className="k0-page"><RoadOperations incidentId={incident.id} /></div></AppShell>;
}
