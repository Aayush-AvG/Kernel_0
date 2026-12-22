import { connection, NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(request: NextRequest) {
  await connection();

  try {
    const incidentId = request.nextUrl.searchParams.get("incidentId");
    const requestedLimit = Number(request.nextUrl.searchParams.get("limit") ?? 50);
    const limit = Number.isFinite(requestedLimit) ? Math.min(100, Math.max(1, Math.floor(requestedLimit))) : 50;
    if (!incidentId) return NextResponse.json({ error: "An incident ID is required." }, { status: 400 });
    const incident = await prisma.incident.findUnique({ where: { id: incidentId }, select: { id: true, title: true } });
    if (!incident) return NextResponse.json({ error: "Incident not found." }, { status: 404 });
    const events = await prisma.auditEvent.findMany({
      where: { incidentId }, orderBy: { createdAt: "desc" }, take: limit,
      select: { id: true, action: true, summary: true, metadata: true, createdAt: true },
    });
    return NextResponse.json({ incident, events, lastUpdated: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[ACTIVITY_GET]", error);
    return NextResponse.json({ error: "Unable to retrieve incident activity." }, { status: 500 });
  }
}
