import { NextResponse } from "next/server";
import { buildReport, NEUTRAL_OBSERVATIONS } from "@/lib/scoring.ts";
import { getObservations } from "@/lib/vision.ts";
import type { PixelMetrics } from "@/lib/types.ts";

export const runtime = "nodejs";
// Give the AI call enough time on Vercel (it falls back to pixel checks after ~30s anyway).
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const { image, metrics } = (await req.json()) as { image?: string; metrics?: PixelMetrics };
    if (!image || !metrics) return NextResponse.json({ error: "Missing image or metrics" }, { status: 400 });
    if (image.length > 4_000_000) return NextResponse.json({ error: "Image too large" }, { status: 413 });

    let aiUsed = true;
    let obs = NEUTRAL_OBSERVATIONS;
    let corrections: string[] = [];
    let warning: string | undefined;
    let provider = "none";
    try {
      ({ obs, corrections, provider } = await getObservations(image));
    } catch (e) {
      aiUsed = false;
      warning = (e as Error).message === "NO_KEY"
        ? "No API key set (GEMINI_API_KEY or ANTHROPIC_API_KEY) — running pixel checks only."
        : (e as Error).name === "TimeoutError"
          ? "AI check took longer than 30s — showing pixel checks only. Try again."
          : `AI check failed (${(e as Error).message}) — running pixel checks only.`;
    }

    const report = buildReport(metrics, obs, aiUsed);
    report.checks.unshift(...corrections);
    if (aiUsed) report.checks.push(`Vision observations from ${provider}; the score itself comes from our own rules.`);
    return NextResponse.json({ report, observations: aiUsed ? obs : null, metrics, warning });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
