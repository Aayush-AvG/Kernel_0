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

const reviewSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().trim().max(500).nullable().optional(),
}).strict();

export async function PATCH(request: Request, context: { params: Promise<{ updateId: string }> }) {
  if (!isAuthorized(request)) return NextResponse.json({ error: "Facility review access is not configured or the key is invalid." }, { status: 403 });
  try {
    const { updateId } = await context.params;
    const parsed = reviewSchema.safeParse(await request.json());
    if (!parsed.success) return NextResponse.json({ error: "Invalid review decision." }, { status: 400 });

    const updated = await prisma.facilityUpdateSuggestion.updateMany({
      where: { id: updateId, status: "PENDING" },
      data: {
        status: parsed.data.status,
        reviewNote: parsed.data.reviewNote ?? null,
        reviewedAt: new Date(),
      },
    });

    if (updated.count !== 1) {
      const existing = await prisma.facilityUpdateSuggestion.findUnique({ where: { id: updateId }, select: { id: true } });
      return NextResponse.json(
        { error: existing ? "This suggestion has already been reviewed." : "Suggestion not found." },
        { status: existing ? 409 : 404 },
      );
    }

    const suggestion = await prisma.facilityUpdateSuggestion.findUnique({ where: { id: updateId } });
    return NextResponse.json({ success: true, suggestion });
  } catch (error) {
    console.error("[GLOBAL_FACILITY_SUGGESTION_REVIEW]", error);
    return NextResponse.json({ error: "Unable to record the facility review decision." }, { status: 500 });
  }
}
