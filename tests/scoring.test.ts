import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReport, rankReports, NEUTRAL_OBSERVATIONS, WEIGHTS } from "../lib/scoring.ts";
import { sanitizeObservations } from "../lib/vision.ts";
import type { PixelMetrics, VisionObservations } from "../lib/types.ts";

const goodPixels: PixelMetrics = { width: 1080, height: 1350, megapixels: 1.46, aspectRatio: 0.8, meanLuma: 130, contrast: 55, clippedHighlights: 0.01, crushedShadows: 0.02, sharpness: 400 };
const goodObs: VisionObservations = { ...NEUTRAL_OBSERVATIONS, faceSize: "large", expression: "smile", faceLighting: "good", background: "clean", eyeContact: true };
const obs = (o: Partial<VisionObservations>): VisionObservations => ({ ...goodObs, ...o, safety: { ...goodObs.safety, ...(o.safety ?? {}) } });

test("weights add up to 100", () => {
  assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
});

test("an ideal photo scores 10 and is 'great'", () => {
  const r = buildReport(goodPixels, goodObs, true);
  assert.equal(r.score, 10);
  assert.equal(r.verdict, "great");
});

test("sunglasses cap the score at 6.5", () => {
  const r = buildReport(goodPixels, obs({ faceCoveredBy: "sunglasses", eyeContact: false }), true);
  assert.ok(r.score <= 6.5);
  assert.ok(r.improvements[0].tip.toLowerCase().includes("sunglasses"));
});

test("group photo is capped at 5", () => {
  const r = buildReport(goodPixels, obs({ personCount: 4 }), true);
  assert.ok(r.score <= 5);
});

test("no face means don't use", () => {
  const r = buildReport(goodPixels, obs({ mainFaceVisible: false, faceSize: "none", framing: "no_person", personCount: 0 }), true);
  assert.equal(r.verdict, "dont_use");
});

test("any safety flag means not allowed", () => {
  const r = buildReport(goodPixels, obs({ safety: { ...goodObs.safety, weapon: true } }), true);
  assert.equal(r.verdict, "not_allowed");
  assert.ok(r.score <= 1);
});

test("dark, blurry photo scores low and tips mention light and focus", () => {
  const r = buildReport({ ...goodPixels, meanLuma: 40, sharpness: 20 }, goodObs, true);
  assert.ok(r.score <= 5);
  const tips = r.improvements.map((i) => i.tip).join(" ");
  assert.match(tips, /window|daylight|light/i);
});

test("projected score is never below the current score", () => {
  const r = buildReport({ ...goodPixels, aspectRatio: 1.5 }, obs({ background: "busy", expression: "serious" }), true);
  assert.ok(r.projectedScore >= r.score);
});

test("AI and pixel disagreement is logged and pixels win", () => {
  const r = buildReport({ ...goodPixels, meanLuma: 35, crushedShadows: 0.4 }, obs({ faceLighting: "good" }), true);
  assert.ok(r.checks.some((c) => c.startsWith("Lighting:")));
});

test("sanitizer repairs bad AI output", () => {
  const { obs: o, corrections } = sanitizeObservations({ faceSize: "huge", faceCoveredBy: "sunglasses", eyeContact: true, personCount: "two" });
  assert.equal(o.faceSize, "medium");
  assert.equal(o.eyeContact, false);
  assert.ok(corrections.length > 0);
});

test("ranking puts the best photo first", () => {
  const a = { name: "a", report: buildReport(goodPixels, obs({ background: "busy" }), true) };
  const b = { name: "b", report: buildReport(goodPixels, goodObs, true) };
  const c = { name: "c", report: buildReport(goodPixels, obs({ personCount: 3 }), true) };
  assert.deepEqual(rankReports([a, b, c]).map((x) => x.name), ["b", "a", "c"]);
});

import { readFileSync } from "node:fs";
import { readExifDate } from "../lib/imageMetrics.ts";

const ab = (p: string) => { const b = readFileSync(new URL(p, import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

test("EXIF capture date is read from a JPEG", () => {
  assert.equal(readExifDate(ab("./exif-2019.jpg")), "2019-07-14");
  assert.equal(readExifDate(ab("./no-exif.jpg")), null);
});

test("old photo (EXIF > 3 years) loses authenticity points and gets a tip", () => {
  const r = buildReport({ ...goodPixels, takenAt: "2019-07-14" }, goodObs, true, new Date("2026-12-18"));
  const auth = r.factors.find((f) => f.id === "authenticity")!;
  assert.ok(auth.points < auth.weight);
  assert.ok(r.improvements.some((i) => /last 1–2 years/.test(i.tip)));
});

test("mirror selfie and awkward pose reduce composition", () => {
  const base = buildReport(goodPixels, goodObs, true).factors.find((f) => f.id === "composition")!.points;
  const r = buildReport(goodPixels, obs({ selfieType: "mirror", pose: "awkward" }), true).factors.find((f) => f.id === "composition")!;
  assert.ok(r.points < base);
});

test("AI 'looks dated' is overruled by a recent EXIF date", () => {
  const r = buildReport({ ...goodPixels, takenAt: "2026-06-01" }, obs({ looksDated: true }), true, new Date("2026-12-18"));
  assert.ok(r.checks.some((c) => c.startsWith("Recency: AI said")));
});
