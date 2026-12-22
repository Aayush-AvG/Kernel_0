
import "server-only";

import { prisma } from "@/lib/prisma";
import { distanceMeters } from "@/lib/geography/distance";
import { PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS } from "@/lib/geography/constants";
import {
  generateEmergencyGuidance,
  INCIDENT_TYPES,
  type IncidentType,
  type GuidanceCandidate,
} from "@/lib/ai/emergency-guidance";

function readIncidentType(metadata: unknown): IncidentType {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return "OTHER";
  }

  const value = (metadata as Record<string, unknown>).incidentType;

  return typeof value === "string" &&
    (INCIDENT_TYPES as readonly string[]).includes(value)
    ? (value as IncidentType)
    : "OTHER";
}

export async function generateAndStoreIncidentGuidance(incidentId: string) {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId },
    select: {
      id: true,
      title: true,
      description: true,
      severity: true,
      city: true,
      region: true,
      countryName: true,
      centerLatitude: true,
      centerLongitude: true,
    },
  });

  if (!incident) {
    throw new Error("Incident not found.");
  }

  const createdEvent = await prisma.auditEvent.findFirst({
    where: {
      incidentId,
      action: "INCIDENT_CREATED",
    },
    orderBy: { createdAt: "asc" },
    select: { metadata: true },
  });

  const incidentType = readIncidentType(createdEvent?.metadata);
  const candidates: GuidanceCandidate[] = [];

  if (
    incident.centerLatitude !== null &&
    incident.centerLongitude !== null
  ) {
    const latitude = incident.centerLatitude;
    const longitude = incident.centerLongitude;
    const latitudeDelta =
      PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS / 111_000;

    const longitudeDelta = Math.min(
      180,
      latitudeDelta /
        Math.max(0.0001, Math.cos((latitude * Math.PI) / 180)),
    );

    try {
      const shelters = await prisma.shelter.findMany({
        where: {
          isVerified: true,
          isAvailable: true,
          incident: {
            is: {
              status: { not: "RESOLVED" },
            },
          },
          latitude: {
            gte: Math.max(-90, latitude - latitudeDelta),
            lte: Math.min(90, latitude + latitudeDelta),
          },
          longitude: {
            gte: Math.max(-180, longitude - longitudeDelta),
            lte: Math.min(180, longitude + longitudeDelta),
          },
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: 500,
        select: {
          id: true,
          name: true,
          facilityType: true,
          latitude: true,
          longitude: true,
          capacity: true,
          occupied: true,
        },
      });

      const seen = new Set<string>();

      for (const shelter of shelters) {
        const availablePlaces = Math.max(
          0,
          shelter.capacity - shelter.occupied,
        );

        if (availablePlaces <= 0) continue;

        const distance = distanceMeters(
          latitude,
          longitude,
          shelter.latitude,
          shelter.longitude,
        );

        if (
          distance === null ||
          distance > PUBLIC_SHELTER_DISCOVERY_RADIUS_METERS
        ) {
          continue;
        }

        const identity = [
          shelter.name.trim().toLowerCase(),
          shelter.latitude.toFixed(4),
          shelter.longitude.toFixed(4),
        ].join("|");

        if (seen.has(identity)) continue;
        seen.add(identity);

        candidates.push({
          id: shelter.id,
          name: shelter.name,
          facilityType: shelter.facilityType,
          latitude: shelter.latitude,
          longitude: shelter.longitude,
          availablePlaces,
          distanceMeters: distance,
          routeVerified: false,
          routeSummary: null,
        });
      }

      candidates.sort(
        (a, b) =>
          (a.distanceMeters ?? Infinity) -
          (b.distanceMeters ?? Infinity),
      );

      candidates.splice(20);
    } catch (error) {
      // A shelter lookup failure must never prevent hazard guidance.
      console.error("[INCIDENT_SAFETY_CANDIDATE_LOOKUP]", error);
    }
  }

  const generated = await generateEmergencyGuidance({
    incidentType,
    incidentTitle: incident.title,
    incidentDescription: incident.description,
    severity: incident.severity,
    locationLabel: [
      incident.city,
      incident.region,
      incident.countryName,
    ].filter(Boolean).join(", ") || "Selected incident location",
    candidates,
  });

  await prisma.auditEvent.create({
    data: {
      incidentId,
      action: "AI_SAFETY_GUIDANCE_GENERATED",
      summary: "Gemini generated immediate incident safety guidance.",
      metadata: {
        incidentType,
        model: generated.model,
        guidance: generated.guidance,
      },
    },
  });

  return generated.guidance;
}
