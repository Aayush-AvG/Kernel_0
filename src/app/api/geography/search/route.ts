import { connection, NextResponse } from "next/server";
import { z } from "zod";
import { searchLocations } from "@/lib/geography/nominatim";

const schema = z.object({
  q: z.string().trim().min(2).max(180),
});

export async function GET(request: Request) {
  await connection();

  try {
    const url = new URL(request.url);

    const parsed = schema.safeParse({
      q: url.searchParams.get("q"),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Enter a valid location search." },
        { status: 400 },
      );
    }

    const result = await searchLocations(
      parsed.data.q,
      8,
    );

    return NextResponse.json(
      {
        results: result.value,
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
    console.error("[GEOGRAPHY_SEARCH]", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Location search is temporarily unavailable.",
      },
      { status: 503 },
    );
  }
}