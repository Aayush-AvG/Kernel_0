import { NextResponse } from "next/server";
import { createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const locationSchema = z.object({
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  accuracyMeters: z.number().finite().min(0).max(100000).nullable().optional(),
}).strict();

async function findSession(token: string) {
  if (token.length < 35 || token.length > 100) return null;
  const tokenHash = createHash("sha256").update(token).digest("hex");
  return prisma.routeTrackingSession.findUnique({
    where: { tokenHash },
    include: {
      assignment: {
        select: {
          id: true, route: true, people: true, status: true,
          request: {
            select: {
              status: true,
              originNode: { select: { id: true, name: true, latitude: true, longitude: true } },
              incident: { select: { status: true } },
            },
          },
          shelter: { select: { id: true, name: true, latitude: true, longitude: true } },
        },
      },
    },
  });
}

export async function GET(_request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const session = await findSession(token);
    if (!session) return NextResponse.json({ error: "Tracking link not found." }, { status: 404 });

    let effectiveStatus = session.status;
    if (session.expiresAt <= new Date() && effectiveStatus === "ACTIVE") {
      await prisma.routeTrackingSession.updateMany({
        where: { id: session.id, status: "ACTIVE" },
        data: { status: "EXPIRED" },
      });
      effectiveStatus = "EXPIRED";
    } else if (
      effectiveStatus === "ACTIVE" &&
      (session.assignment.status !== "ACTIVE" ||
        session.assignment.request.status !== "ASSIGNED" ||
        session.assignment.request.incident.status === "RESOLVED")
    ) {
      await prisma.routeTrackingSession.updateMany({
        where: { id: session.id, status: "ACTIVE" },
        data: { status: "STOPPED" },
      });
      effectiveStatus = "STOPPED";
    }

    const routeIds = Array.isArray(session.assignment.route)
      ? session.assignment.route.filter((value): value is string => typeof value === "string")
      : [];
    const routeNodes = routeIds.length
      ? await prisma.roadNode.findMany({
          where: { id: { in: routeIds } },
          select: { id: true, name: true, latitude: true, longitude: true },
        })
      : [];
    const routeMap = new Map(routeNodes.map((node) => [node.id, node]));

    return NextResponse.json({
      status: effectiveStatus,
      expiresAt: session.expiresAt.toISOString(),
      lastLocation: session.lastLatitude === null || session.lastLongitude === null
        ? null
        : {
            latitude: session.lastLatitude,
            longitude: session.lastLongitude,
            accuracyMeters: session.accuracyMeters,
            lastSeenAt: session.lastSeenAt?.toISOString() ?? null,
          },
      route: routeIds.flatMap((id) => {
        const node = routeMap.get(id);
        return node ? [node] : [];
      }),
      origin: session.assignment.request.originNode,
      destination: session.assignment.shelter,
      people: session.assignment.people,
      assignmentStatus: session.assignment.status,
    }, { headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (error) {
    console.error("[TRACKING_GET]", error);
    return NextResponse.json({ error: "Unable to load tracking session." }, { status: 500 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const parsed = locationSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid location update." }, { status: 400 });
    const session = await findSession(token);
    if (!session) return NextResponse.json({ error: "Tracking link not found." }, { status: 404 });
    if (
      session.status !== "ACTIVE" ||
      session.expiresAt <= new Date() ||
      session.assignment.status !== "ACTIVE" ||
      session.assignment.request.status !== "ASSIGNED" ||
      session.assignment.request.incident.status === "RESOLVED"
    ) {
      const nextStatus = session.expiresAt <= new Date() ? "EXPIRED" : "STOPPED";
      await prisma.routeTrackingSession.updateMany({
        where: { id: session.id, status: "ACTIVE" },
        data: { status: nextStatus },
      });
      return NextResponse.json({ error: "Tracking session is stopped, expired, or no longer attached to an active assignment." }, { status: 410 });
    }
    const updated = await prisma.routeTrackingSession.updateMany({
      where: { id: session.id, status: "ACTIVE", expiresAt: { gt: new Date() } },
      data: { lastLatitude: parsed.data.latitude, lastLongitude: parsed.data.longitude, accuracyMeters: parsed.data.accuracyMeters ?? null, lastSeenAt: new Date() },
    });
    if (updated.count !== 1) return NextResponse.json({ error: "Tracking session is no longer active." }, { status: 410 });
    return NextResponse.json({ success: true, receivedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[TRACKING_LOCATION_POST]", error);
    return NextResponse.json({ error: "Unable to save location update." }, { status: 500 });
  }
}

export async function DELETE(_request: Request, context: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await context.params;
    const session = await findSession(token);
    if (!session) return NextResponse.json({ error: "Tracking link not found." }, { status: 404 });
    await prisma.routeTrackingSession.update({ where: { id: session.id }, data: { status: "STOPPED" } });
    return NextResponse.json({ success: true, status: "STOPPED" });
  } catch (error) {
    console.error("[TRACKING_STOP]", error);
    return NextResponse.json({ error: "Unable to stop tracking." }, { status: 500 });
  }
}
