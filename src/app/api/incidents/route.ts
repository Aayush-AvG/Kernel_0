import { after, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { initializeIncidentGeography } from "@/lib/geography/initialize-incident";
import { INCIDENT_TYPES } from "@/lib/ai/emergency-guidance";

const createIncidentSchema = z.object({
  title: z.string().trim().min(3).max(120),
  incidentType: z.enum(INCIDENT_TYPES).default("OTHER"),
  severity: z.number().int().min(1).max(5),
description: z.string().trim().max(2000).nullable().optional(),

countryCode: z
  .string()
  .trim()
  .regex(/^[a-z]{2}$/i)
  .transform((value) => value.toLowerCase())
  .nullable()
  .optional(),

countryName: z.string().trim().max(100).nullable().optional(),

city: z.string().trim().max(120).nullable().optional(),

region: z.string().trim().max(120).nullable().optional(),

latitude: z.number().min(-90).max(90),
longitude: z.number().min(-180).max(180),
});

const incidentSelect = {
  id: true,
  title: true,
  description: true,
  severity: true,
  status: true,
  countryCode: true,
  countryName: true,
  region: true,
  city: true,
  centerLatitude: true,
  centerLongitude: true,
  boundsSouth: true,
  boundsWest: true,
  boundsNorth: true,
  boundsEast: true,
  roadNetworkStatus: true,
  facilityDiscoveryStatus: true,
  roadNetworkError: true,
  facilityDiscoveryError: true,
  geographyUpdatedAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

function serializeIncident<T extends {
  centerLatitude: number | null;
  centerLongitude: number | null;
}>(incident: T) {
  return {
    ...incident,
    latitude: incident.centerLatitude,
    longitude: incident.centerLongitude,
    hasLocation:
      incident.centerLatitude !== null &&
      incident.centerLongitude !== null,
  };
}

export async function GET(request: Request) {
  try {
    const incidents = await prisma.incident.findMany({
      orderBy: [
        { updatedAt: "desc" },
        { createdAt: "desc" },
      ],
      take: 100,
      select: incidentSelect,
    });

    const requestedIncidentId = new URL(request.url)
      .searchParams.get("incidentId");

    const selectedIncident = requestedIncidentId
      ? await prisma.incident.findUnique({
          where: { id: requestedIncidentId },
          select: incidentSelect,
        })
      : null;

    return NextResponse.json({
      incident: selectedIncident
        ? serializeIncident(selectedIncident)
        : null,

      incidents: incidents.map(serializeIncident),

      total: incidents.length,
    });
  } catch (error) {
    console.error("[INCIDENT_GET]", error);

    return NextResponse.json(
      { error: "Unable to retrieve incidents." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const parsed = createIncidentSchema.safeParse(
      await request.json(),
    );

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Invalid incident details.",
          details: parsed.error.flatten(),
        },
        { status: 400 },
      );
    }

    const data = parsed.data;

    // Geographic loading area: approximately 5 km around the
    // selected incident centre.
const latitudeDelta = 5 / 111;

const longitudeDelta = Math.min(
  180,
  latitudeDelta /
    Math.max(
      0.0001,
      Math.cos((data.latitude * Math.PI) / 180),
    ),
);

    const bounds = {
      boundsSouth: Math.max(
        -90,
        data.latitude - latitudeDelta,
      ),
      boundsNorth: Math.min(
        90,
        data.latitude + latitudeDelta,
      ),
      boundsWest: Math.max(
        -180,
        data.longitude - longitudeDelta,
      ),
      boundsEast: Math.min(
        180,
        data.longitude + longitudeDelta,
      ),
    };

    const incident = await prisma.$transaction(async (tx) => {
      const created = await tx.incident.create({
        data: {
          title: data.title,
          severity: data.severity,
          status: "ACTIVE",
description: data.description ?? null,
countryCode: data.countryCode ?? null,
countryName: data.countryName ?? null,
city: data.city ?? null,
region: data.region ?? null,
centerLatitude: data.latitude,
centerLongitude: data.longitude,

          ...bounds,

          roadNetworkStatus: "PENDING",
          facilityDiscoveryStatus: "PENDING",
        },
      });

      const locationLabel = [
        data.city,
        data.region,
        data.countryName,
      ].filter(Boolean).join(", ");

      await tx.auditEvent.create({
        data: {
          incidentId: created.id,
          action: "INCIDENT_CREATED",
          summary:
            `Incident "${created.title}" created in ${locationLabel}.`,
          metadata: {
            incidentType: data.incidentType,
            countryCode: data.countryCode,
            countryName: data.countryName,
            city: data.city ?? null,
            region: data.region ?? null,
            latitude: data.latitude,
            longitude: data.longitude,
            bounds,
          },
        },
      });

      return created;
    });

  after(async () => {
  await initializeIncidentGeography(incident.id).catch((error) => {
    console.error("[INCIDENT_GEOGRAPHY_INITIALIZATION]", error);
  });
});

    return NextResponse.json(
      {
        success: true,
        incident: serializeIncident(incident),
        initializationQueued: true,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[INCIDENT_POST]", error);

    return NextResponse.json(
      { error: "Unable to create incident." },
      { status: 500 },
    );
  }
}