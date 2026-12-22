import { NextResponse } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const createSchema = z.object({ assignmentId: z.string().min(1) }).strict();

export async function POST(request: Request) {
  try {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "A valid assignment is required." }, { status: 400 });

    const assignment = await prisma.assignment.findUnique({
      where: { id: parsed.data.assignmentId },
      select: {
        id: true, status: true,
        request: { select: { incidentId: true, status: true, incident: { select: { status: true } } } },
      },
    });
    if (!assignment || assignment.status !== "ACTIVE" || assignment.request.status !== "ASSIGNED" || assignment.request.incident.status === "RESOLVED") {
      return NextResponse.json({ error: "Only an active evacuation assignment can be tracked." }, { status: 409 });
    }

    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 8 * 60 * 60 * 1000);
    await prisma.routeTrackingSession.updateMany({ where: { assignmentId: assignment.id, status: "ACTIVE" }, data: { status: "STOPPED" } });
    const session = await prisma.routeTrackingSession.create({
      data: { incidentId: assignment.request.incidentId, assignmentId: assignment.id, tokenHash, expiresAt },
      select: { id: true, expiresAt: true },
    });

    return NextResponse.json({
      success: true,
      sessionId: session.id,
      sharePath: `/track/${token}/share`,
      viewerPath: `/track/${token}`,
      expiresAt: session.expiresAt.toISOString(),
      notice: "The sharing page asks the traveller to explicitly start location sharing. Anyone with the viewer link can see the latest shared location until the session expires or is stopped.",
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[TRACKING_SESSION_CREATE]", error);
    return NextResponse.json({ error: "Unable to create a route tracking session." }, { status: 500 });
  }
}
