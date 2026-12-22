
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateAndStoreIncidentGuidance } from "@/lib/ai/incident-guidance-service";

type RouteContext = {
  params: Promise<{ incidentId: string }>;
};

function failureReason(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return null;
  }

  const value = (metadata as Record<string, unknown>).failureReason;
  return typeof value === "string" ? value : null;
}

export async function GET(
  _request: Request,
  { params }: RouteContext,
) {
  const { incidentId } = await params;

  try {
    const incident = await prisma.incident.findUnique({
      where: { id: incidentId },
      select: { id: true },
    });

    if (!incident) {
      return NextResponse.json(
        { status: "NOT_FOUND" },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }

    const [generated, failed] = await Promise.all([
      prisma.auditEvent.findFirst({
        where: {
          incidentId,
          action: "AI_SAFETY_GUIDANCE_GENERATED",
        },
        orderBy: { createdAt: "desc" },
        select: { metadata: true, createdAt: true },
      }),
      prisma.auditEvent.findFirst({
        where: {
          incidentId,
          action: "AI_SAFETY_GUIDANCE_FAILED",
        },
        orderBy: { createdAt: "desc" },
        select: { metadata: true, createdAt: true },
      }),
    ]);

    const headers = { "Cache-Control": "no-store" };

    if (failed && (!generated || failed.createdAt > generated.createdAt)) {
      return NextResponse.json({
        status: "UNAVAILABLE",
        failureReason: failureReason(failed.metadata),
      }, { headers });
    }

    if (!generated) {
      return NextResponse.json({ status: "PENDING" }, { headers });
    }

    const metadata = generated.metadata;
    const guidance =
      metadata && typeof metadata === "object" && !Array.isArray(metadata)
        ? (metadata as Record<string, unknown>).guidance ?? null
        : null;

    return NextResponse.json({
      status: guidance ? "READY" : "PENDING",
      guidance,
      generatedAt: generated.createdAt.toISOString(),
    }, { headers });
  } catch (error) {
    console.error("[INCIDENT_SAFETY_GUIDANCE_GET]", error);

    return NextResponse.json(
      { status: "ERROR", error: "Unable to read saved guidance." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function POST(
  _request: Request,
  { params }: RouteContext,
) {
  const { incidentId } = await params;

  try {
    const guidance = await generateAndStoreIncidentGuidance(incidentId);

    return NextResponse.json({
      status: "READY",
      guidance,
    }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    const reason = error instanceof Error
      ? `${error.name}: ${error.message}`
      : String(error);

    console.error("[INCIDENT_SAFETY_GUIDANCE_GENERATION]", error);

    await prisma.auditEvent.create({
      data: {
        incidentId,
        action: "AI_SAFETY_GUIDANCE_FAILED",
        summary: "Immediate incident safety guidance could not be generated.",
        metadata: {
          failureReason: reason.slice(0, 500),
          model: process.env.GEMINI_MODEL?.trim() || "gemini-helium",
        },
      },
    }).catch((auditError) => {
      console.error("[INCIDENT_SAFETY_GUIDANCE_FAILURE_AUDIT]", auditError);
    });

    return NextResponse.json({
      status: "UNAVAILABLE",
      error: reason.slice(0, 350),
    }, {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
