import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { reverseLocation } from "@/lib/geography/nominatim";

const schema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

export async function GET(request: Request) {
  await connection();

  try {
    const url = new URL(request.url);

    const parsed = schema.safeParse({
      lat: url.searchParams.get("lat"),
      lon: url.searchParams.get("lon"),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Valid coordinates are required." },
        { status: 400 },
      );
    }

    const result = await reverseLocation(
      parsed.data.lat,
      parsed.data.lon,
    );

    return NextResponse.json(
      {
        place: result.value,
        cached: result.cached,
        stale: result.stale,
        source: "OpenStreetMap Nominatim",
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    console.error("[GEOGRAPHY_REVERSE]", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Reverse geocoding is temporarily unavailable.",
      },
      { status: 503 },
    );
  }
}