import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const createSchema = z.object({
  incidentId: z.string().min(1).nullable().optional(),
  title: z.string().trim().min(4).max(140),
  reportType: z.enum([
    "FLOODING",
    "EARTHQUAKE",
    "LANDSLIDE",
    "FIRE",
    "SEVERE_WEATHER",
    "INFRASTRUCTURE_FAILURE",
    "HAZARDOUS_MATERIAL",
    "OTHER",
  ]),
  description: z.string().trim().min(20).max(10000),
  reporterName: z.string().trim().max(120).nullable().optional(),
  reporterContact: z.string().trim().max(180).nullable().optional(),
  locationText: z.string().trim().min(2).max(240),
  countryCode: z.string().trim().length(2).nullable().optional(),
  countryName: z.string().trim().max(100).nullable().optional(),
  region: z.string().trim().max(120).nullable().optional(),
  city: z.string().trim().max(120).nullable().optional(),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  severity: z.number().int().min(1).max(5),
});

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const search = url.searchParams.get("q")?.trim();
    const where = {
      ...(status && ["PENDING", "VERIFIED", "REJECTED"].includes(status)
        ? { status: status as "PENDING" | "VERIFIED" | "REJECTED" }
        : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { description: { contains: search, mode: "insensitive" as const } },
              { locationText: { contains: search, mode: "insensitive" as const } },
              { city: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [reports, counts] = await Promise.all([
      prisma.fieldReport.findMany({
        where,
        orderBy: [{ createdAt: "desc" }],
        take: 200,
        include: {
          incident: { select: { id: true, title: true, status: true } },
        },
      }),
      prisma.fieldReport.groupBy({
        by: ["status"],
        _count: { _all: true },
      }),
    ]);

    return NextResponse.json(
      {
        reports,
        counts: Object.fromEntries(
          counts.map((item) => [item.status, item._count._all]),
        ),
        total: reports.length,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("[FIELD_REPORTS_GET]", error);
    return NextResponse.json({ error: "Unable to retrieve field reports." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const parsed = createSchema.safeParse(await request.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Check the report details and location.", details: parsed.error.flatten() },
        { status: 400 },
      );
    }

    const data = parsed.data;
    if (data.incidentId) {
      const incident = await prisma.incident.findUnique({ where: { id: data.incidentId }, select: { id: true, status: true } });
      if (!incident) return NextResponse.json({ error: "Selected incident was not found." }, { status: 404 });
      if (incident.status === "RESOLVED") return NextResponse.json({ error: "A resolved incident cannot receive a new field report." }, { status: 409 });
    }
    const report = await prisma.$transaction(async (tx) => {
      const created = await tx.fieldReport.create({
        data: {
          ...data,
          incidentId: data.incidentId ?? null,
          reporterName: data.reporterName || null,
          reporterContact: data.reporterContact || null,
          countryCode: data.countryCode?.toLowerCase() ?? null,
          countryName: data.countryName || null,
          region: data.region || null,
          city: data.city || null,
        },
      });

      await tx.fieldReportEvent.create({
        data: {
          reportId: created.id,
          action: "SUBMITTED",
          summary: "Field report submitted for operator review.",
          metadata: {
            reportType: created.reportType,
            severity: created.severity,
            coordinates: [created.latitude, created.longitude],
          },
        },
      });

      return created;
    });

    return NextResponse.json({ success: true, report }, { status: 201 });
  } catch (error) {
    console.error("[FIELD_REPORTS_POST]", error);
    return NextResponse.json({ error: "Unable to submit field report." }, { status: 500 });
  }
}
