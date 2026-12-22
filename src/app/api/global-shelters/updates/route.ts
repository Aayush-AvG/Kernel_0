import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

function isAuthorized(request: Request) {
  const expected = process.env.FACILITY_REVIEW_KEY;
  const supplied = request.headers.get("x-facility-review-key");
  if (!expected || !supplied) return false;
  const expectedBytes = Buffer.from(expected);
  const suppliedBytes = Buffer.from(supplied);
  return expectedBytes.length === suppliedBytes.length && timingSafeEqual(expectedBytes, suppliedBytes);
}

const suggestionSchema = z.object({
  sourceRef: z.string().regex(/^(node|way|relation)\/\d+$/),
  facilityName: z.string().trim().min(2).max(180),
  suggestedCapacity: z.number().int().min(0).max(100000).nullable().optional(),
  suggestedOpeningHours: z.string().trim().max(180).nullable().optional(),
  suggestedPhone: z.string().trim().max(80).nullable().optional(),
  suggestedStatus: z.enum(["OPEN", "FULL", "CLOSED", "UNKNOWN"]).nullable().optional(),
  notes: z.string().trim().min(10).max(1200),
  contributorName: z.string().trim().max(100).nullable().optional(),
}).strict();

export async function POST(request: Request) {
  try {
    const parsed = suggestionSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Please check the facility update details.", details: parsed.error.flatten() }, { status: 400 });
    const suggestion = await prisma.facilityUpdateSuggestion.create({
      data: { ...parsed.data, suggestedCapacity: parsed.data.suggestedCapacity ?? null, suggestedOpeningHours: parsed.data.suggestedOpeningHours || null, suggestedPhone: parsed.data.suggestedPhone || null, suggestedStatus: parsed.data.suggestedStatus || null, contributorName: parsed.data.contributorName || null },
      select: { id: true, status: true, createdAt: true },
    });
    return NextResponse.json({ success: true, suggestion, message: "Your update was submitted for operator review. It will not change the public facility record until approved." }, { status: 201 });
  } catch (error) {
    console.error("[GLOBAL_FACILITY_SUGGESTION_POST]", error);
    return NextResponse.json({ error: "Unable to submit this facility update." }, { status: 500 });
  }
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Facility review access is not configured or the key is invalid." }, { status: 403 });
  try {
    const status = new URL(request.url).searchParams.get("status") === "ALL" ? undefined : "PENDING";
    const suggestions = await prisma.facilityUpdateSuggestion.findMany({ where: status ? { status } : {}, orderBy: { createdAt: "asc" }, take: 200 });
    return NextResponse.json({ suggestions }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("[GLOBAL_FACILITY_SUGGESTIONS_GET]", error);
    return NextResponse.json({ error: "Unable to load facility update suggestions." }, { status: 500 });
  }
}
