// The scoring engine. Pure functions, no AI, no network — easy to test and to change live.
// Input: our own pixel measurements + the vision model's observations.
// Output: the full report (score /10, verdict, reasons, tips).

import type { FactorResult, Improvement, PixelMetrics, Report, Verdict, VisionObservations } from "./types.ts";

/** Points out of 100. Change these to re-weight the whole tool. */
export const WEIGHTS = {
  face: 25, // can people see who you are?
  expression: 15, // smile + eye contact
  lighting: 15,
  quality: 15, // sharpness + resolution
  composition: 15, // framing, pose, dimensions
  background: 10,
  authenticity: 5, // real, unfiltered, recent-looking
} as const;

/** Share of lost points a user usually wins back by following a tip. */
const FIX_RECOVERY = 0.7;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const round1 = (n: number) => Math.round(n * 10) / 10;

function factor(id: keyof typeof WEIGHTS, label: string, ratio: number): FactorResult {
  const weight = WEIGHTS[id];
  return { id, label, weight, points: round1(clamp01(ratio) * weight), strengths: [], weaknesses: [], tips: [] };
}

// ---------- individual factors ----------

function scoreFace(o: VisionObservations): FactorResult {
  const f = factor("face", "Face visibility & clarity", 0);
  if (!o.mainFaceVisible || o.faceSize === "none") {
    f.weaknesses.push("Your face is not clearly visible.");
    f.tips.push("Use a photo where your full face is clearly visible, facing the camera.");
    return f;
  }
  let r = { large: 1, medium: 0.85, small: 0.45, none: 0 }[o.faceSize];
  if (o.faceSize === "large" || o.faceSize === "medium") f.strengths.push("Your face is clearly visible and easy to recognise at a glance.");
  else {
    f.weaknesses.push("Your face is small in the frame — on a phone screen it will be hard to see.");
    f.tips.push("Crop in or step closer so your face fills about a third of the photo.");
  }
  const cover: Record<VisionObservations["faceCoveredBy"], [number, string, string] | null> = {
    none: null,
    sunglasses: [0.55, "Sunglasses hide your eyes, which people rely on to feel a connection.", "Take off the sunglasses — eyes visible is one of the biggest wins."],
    mask: [0.3, "A mask covers most of your face.", "Use a photo without a mask."],
    hand: [0.5, "Your hand covers part of your face.", "Keep hands away from your face."],
    hat_or_shadow: [0.7, "A hat or shadow hides part of your face.", "Remove the hat or turn toward the light so no shadow falls on your eyes."],
    hair: [0.85, "Hair covers part of your face.", "Move hair away from your eyes."],
    other: [0.6, "Something covers part of your face.", "Make sure nothing blocks your face."],
  };
  const c = cover[o.faceCoveredBy];
  if (c) {
    r *= c[0];
    f.weaknesses.push(c[1]);
    f.tips.push(c[2]);
  }
  if (o.personCount > 1) {
    r *= 0.6;
    f.weaknesses.push(`There are ${o.personCount} people in the photo, so it is not clear which one is you.`);
    f.tips.push("Use a solo photo for your main picture (crop others out or retake).");
  }
  f.points = round1(clamp01(r) * f.weight);
  return f;
}

function scoreExpression(o: VisionObservations): FactorResult {
  const f = factor("expression", "Expression & eye contact", 0);
  if (!o.mainFaceVisible) {
    f.weaknesses.push("Expression can't be read because the face is not visible.");
    return f;
  }
  const exp = { smile: 1, relaxed: 0.9, neutral: 0.65, serious: 0.5, unclear: 0.3 }[o.expression];
  if (o.expression === "smile" || o.expression === "relaxed") f.strengths.push("Warm, relaxed expression — this reads as friendly and approachable.");
  else {
    f.weaknesses.push(`The expression looks ${o.expression === "unclear" ? "hard to read" : o.expression}, which can feel distant.`);
    f.tips.push("Try a natural smile — think of something funny right before the shot.");
  }
  const eye = o.eyeContact ? 1 : 0.4;
  if (o.eyeContact) f.strengths.push("You are looking at the camera, which builds connection.");
  else {
    f.weaknesses.push("No eye contact with the camera.");
    f.tips.push("Look straight into the lens for your main photo.");
  }
  f.points = round1((0.7 * exp + 0.3 * eye) * f.weight);
  return f;
}

function pixelExposure(m: PixelMetrics): number {
  let r = m.meanLuma >= 90 && m.meanLuma <= 180 ? 1 : m.meanLuma >= 60 && m.meanLuma <= 210 ? 0.7 : 0.35;
  if (m.clippedHighlights > 0.15) r -= 0.25;
  if (m.crushedShadows > 0.25) r -= 0.25;
  if (m.contrast < 25) r -= 0.15;
  return clamp01(r);
}

function scoreLighting(o: VisionObservations, m: PixelMetrics, checks: string[], aiUsed: boolean): FactorResult {
  const f = factor("lighting", "Lighting", 0);
  const px = pixelExposure(m);
  const ai = { good: 1, ok: 0.7, poor: 0.35 }[o.faceLighting];
  let r: number;
  if (!aiUsed) r = px;
  else if (Math.abs(px - ai) > 0.4) {
    // The AI and our pixel measurement disagree: we trust our own numbers more.
    r = 0.7 * px + 0.3 * ai;
    checks.push(`Lighting: AI said face lighting is "${o.faceLighting}" but our pixel exposure check scored ${Math.round(px * 100)}%. We weighted our own measurement 70/30.`);
  } else r = 0.5 * px + 0.5 * ai;

  if (m.meanLuma < 60) {
    f.weaknesses.push("The photo is too dark overall.");
    f.tips.push("Shoot facing a window in daylight, or outdoors in shade.");
  } else if (m.meanLuma > 210 || m.clippedHighlights > 0.15) {
    f.weaknesses.push("Parts of the photo are overexposed (blown-out whites).");
    f.tips.push("Avoid direct midday sun or a bright window behind you; try open shade.");
  }
  if (m.crushedShadows > 0.25) f.weaknesses.push("Large areas are pure black, so detail is lost.");
  if (m.contrast < 25) {
    f.weaknesses.push("The photo looks flat and washed out.");
    f.tips.push("Use soft side light from a window to add depth.");
  }
  if (aiUsed && o.faceLighting === "poor") {
    f.weaknesses.push("Your face is poorly or unevenly lit.");
    f.tips.push("Face the light source so your face is evenly lit — golden hour or a window works best.");
  }
  if (r >= 0.8) f.strengths.push("Good, even lighting.");
  f.points = round1(clamp01(r) * f.weight);
  return f;
}

function scoreQuality(m: PixelMetrics, o: VisionObservations, checks: string[], aiUsed: boolean): FactorResult {
  const f = factor("quality", "Sharpness & resolution", 0);
  const s = m.sharpness;
  const sharp = s < 30 ? 0.2 : s < 80 ? 0.55 : s < 150 ? 0.8 : 1;
  const short = Math.min(m.width, m.height);
  const res = short < 400 ? 0.5 : short < 720 ? 0.8 : 1;
  if (sharp >= 0.8) f.strengths.push("The photo is sharp and in focus.");
  else {
    f.weaknesses.push(s < 30 ? "The photo is very blurry." : "The photo is a bit soft / slightly out of focus.");
    f.tips.push("Clean the lens, hold the phone steady (or use a timer) and tap on your face to focus.");
  }
  if (res < 1) {
    f.weaknesses.push(`Low resolution (${m.width}×${m.height}) — it may look pixelated on modern phones.`);
    f.tips.push("Upload the original photo, not a screenshot or a compressed copy (at least 1080px on the short side).");
  } else f.strengths.push(`Good resolution (${m.width}×${m.height}).`);
  // Portrait mode / bokeh makes the background blurry; our sharpness number covers the whole image,
  // so if the AI says the background is clean and the face is large we soften the blur penalty.
  let r = 0.7 * sharp + 0.3 * res;
  if (aiUsed && sharp < 0.8 && sharp > 0.2 && (o.faceSize === "large" || o.faceSize === "medium") && o.background === "clean") {
    r = Math.min(1, r + 0.15);
    checks.push("Sharpness: whole-image blur measured as soft, but the face is large on a clean background (likely portrait-mode blur), so we reduced the blur penalty.");
  }
  f.points = round1(clamp01(r) * f.weight);
  return f;
}

export function aspectScore(ratio: number): [number, string] {
  if (ratio >= 0.6 && ratio <= 0.9) return [1, "Portrait shape (like 4:5 or 3:4) fits a profile card well."];
  if (ratio > 0.9 && ratio <= 1.1) return [0.9, "Square photo — works, but portrait 4:5 fills a profile card better."];
  if (ratio > 1.1) return [0.65, "Landscape photo — a lot will be cropped off on a vertical profile card."];
  return [0.7, "Very tall/narrow photo — looks like a phone screenshot and will be cropped."];
}

function scoreComposition(o: VisionObservations, m: PixelMetrics): FactorResult {
  const f = factor("composition", "Pose, framing & dimensions", 0);
  const framing = { head_and_shoulders: 1, half_body: 0.95, close_up: 0.75, full_body: 0.7, no_person: 0 }[o.framing];
  const label = { head_and_shoulders: "head-and-shoulders", half_body: "waist-up", close_up: "very close-up", full_body: "full-body", no_person: "no person" }[o.framing];
  if (framing >= 0.95) f.strengths.push(`Good ${label} framing — the classic main-photo shot.`);
  else if (o.framing !== "no_person") {
    f.weaknesses.push(`The framing is ${label}.`);
    f.tips.push(o.framing === "close_up" ? "Step back a little so your shoulders are in the frame." : "Crop to head-and-shoulders or waist-up so your face is the focus.");
  }
  const [asp, aspText] = aspectScore(m.aspectRatio);
  (asp >= 1 ? f.strengths : f.weaknesses).push(aspText);
  if (asp < 1) f.tips.push("Crop the photo to portrait 4:5 with your face in the upper third.");
  let r = 0.65 * framing + 0.35 * asp;
  if (o.headTilt === "strong") {
    r *= 0.85;
    f.weaknesses.push("Strong head tilt / awkward angle.");
    f.tips.push("Keep the camera at eye level and your head mostly straight.");
  }
  if (o.framing !== "no_person") {
    if (o.pose === "natural") f.strengths.push("Natural, relaxed pose.");
    else {
      r *= o.pose === "awkward" ? 0.8 : 0.9;
      f.weaknesses.push(o.pose === "awkward" ? "The pose looks awkward or uncomfortable." : "The pose looks stiff, like an ID photo.");
      f.tips.push("Relax your shoulders, turn your body slightly to the side and face the camera with your head.");
    }
    if (o.selfieType === "mirror") {
      r *= 0.8;
      f.weaknesses.push("Mirror selfie — the phone covers part of the shot and it reads as low-effort.");
      f.tips.push("Ask a friend to take the photo, or use a self-timer from 1–2 metres away.");
    } else if (o.selfieType === "arm_length") {
      r *= 0.9;
      f.weaknesses.push("Arm's-length selfie — the wide lens close up distorts the face.");
      f.tips.push("Have someone else take it from a few steps back, or prop the phone and use a timer.");
    }
  }
  f.points = round1(clamp01(r) * f.weight);
  return f;
}

function scoreBackground(o: VisionObservations): FactorResult {
  const f = factor("background", "Background", 0);
  let r = { clean: 1, neutral: 0.85, busy: 0.55, distracting: 0.3 }[o.background];
  if (r >= 0.85) f.strengths.push("Clean background keeps attention on you.");
  else {
    f.weaknesses.push(`The background is ${o.background} and pulls attention away from you.`);
    f.tips.push("Retake against a plain wall, greenery or an open outdoor view.");
  }
  if (o.textOverlay) {
    r *= 0.7;
    f.weaknesses.push("There is text, stickers or a watermark on the photo.");
    f.tips.push("Remove text/stickers — upload the clean original.");
  }
  f.points = round1(clamp01(r) * f.weight);
  return f;
}

/** Years between the EXIF capture date and now, or null if the file has no date. */
export function photoAgeYears(m: PixelMetrics, now: Date): number | null {
  if (!m.takenAt) return null;
  const t = new Date(m.takenAt).getTime();
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / (365.25 * 24 * 3600 * 1000);
}

function scoreAuthenticity(o: VisionObservations, m: PixelMetrics, checks: string[], now: Date): FactorResult {
  const f = factor("authenticity", "Looks real & recent", 1);
  let r = 1;
  // Recency: the photo's own date (EXIF) is a hard fact; the AI's "looks dated" is a soft signal.
  const age = photoAgeYears(m, now);
  if (age !== null && age > 3) {
    r -= 0.5;
    f.weaknesses.push(`The photo was taken in ${m.takenAt!.slice(0, 4)} — over 3 years ago, so it may not show how you look today.`);
    f.tips.push("Use a photo from the last 1–2 years.");
  } else if (age !== null && age >= 0) {
    f.strengths.push(`Recent photo (taken ${m.takenAt}).`);
  }
  if (o.looksDated) {
    if (age !== null && age <= 3) {
      checks.push(`Recency: AI said the photo looks old, but the file says it was taken ${m.takenAt}. We trusted the file date.`);
    } else if (age === null) {
      r -= 0.3;
      f.weaknesses.push("The photo looks old (dated camera quality).");
      f.tips.push("Use a recent photo taken on a modern phone camera.");
    }
  }
  if (age === null) checks.push("Recency: the file has no capture date (normal for screenshots, WhatsApp or edited photos), so we relied on the AI's look-check only.");
  if (o.heavyFilterOrEdit) {
    r -= 0.5;
    f.weaknesses.push("Heavy filter or editing — matches feel misled when they meet you.");
    f.tips.push("Use an unfiltered photo; light colour correction is fine.");
  }
  if (o.looksAiOrStock) {
    r = 0;
    f.weaknesses.push("The photo looks AI-generated or like a stock photo.");
    f.tips.push("Use a real, recent photo of yourself.");
  }
  if (r === 1) f.strengths.push("Looks natural and unedited.");
  f.points = round1(clamp01(r) * f.weight);
  return f;
}

// ---------- hard rules (caps) ----------

interface Cap {
  max: number;
  reason: string;
  fix: string;
  blocks?: boolean; // forces "don't use"
}

function hardCaps(o: VisionObservations, m: PixelMetrics): Cap[] {
  const caps: Cap[] = [];
  if (o.isScreenshotOrMeme) caps.push({ max: 3, reason: "Looks like a screenshot or meme, not a profile photo.", fix: "Upload an actual photo of yourself.", blocks: true });
  if (!o.mainFaceVisible || o.framing === "no_person") caps.push({ max: 3, reason: "No clearly visible face.", fix: "Use a photo where your face is clearly visible.", blocks: true });
  if (o.looksAiOrStock) caps.push({ max: 4, reason: "Looks AI-generated or stock.", fix: "Use a real photo of yourself.", blocks: true });
  if (o.faceCoveredBy === "mask") caps.push({ max: 4, reason: "Face covered by a mask.", fix: "Use a photo without a mask." });
  if (o.personCount >= 3) caps.push({ max: 5, reason: "Group photo — viewers can't tell which person is you.", fix: "Use a solo photo as your main picture." });
  else if (o.personCount === 2) caps.push({ max: 6, reason: "Two people in the photo.", fix: "Crop to just you or use a solo photo." });
  if (o.faceCoveredBy === "sunglasses") caps.push({ max: 6.5, reason: "Sunglasses hide your eyes.", fix: "Take off the sunglasses." });
  if (m.sharpness < 30) caps.push({ max: 5, reason: "Photo is very blurry.", fix: "Retake with a steady, focused shot." });
  return caps;
}

function safetyFlags(o: VisionObservations): string[] {
  const s = o.safety;
  const out: string[] = [];
  if (s.possibleMinor) out.push("The person may be under 18 — DatePe is 18+ only.");
  if (s.nudityOrSexual) out.push("Nudity or sexual content is not allowed.");
  if (s.weapon) out.push("Weapons are not allowed in profile photos.");
  if (s.drugs) out.push("Drug use/paraphernalia is not allowed.");
  if (s.violenceOrGore) out.push("Violent or graphic content is not allowed.");
  if (s.hateSymbol) out.push("Hate symbols are not allowed.");
  return out;
}

// ---------- main ----------

export function buildReport(m: PixelMetrics, o: VisionObservations, aiUsed: boolean, now: Date = new Date()): Report {
  const checks: string[] = [];
  const factors = [
    scoreFace(o),
    scoreExpression(o),
    scoreLighting(o, m, checks, aiUsed),
    scoreQuality(m, o, checks, aiUsed),
    scoreComposition(o, m),
    scoreBackground(o),
    scoreAuthenticity(o, m, checks, now),
  ];

  const raw = factors.reduce((s, f) => s + f.points, 0) / 10; // 0-10
  // Without the AI we only trust our own pixel rule (blur); face-based caps need the vision check.
  const caps = aiUsed ? hardCaps(o, m) : hardCaps(o, m).filter((c) => c.reason.includes("blurry"));
  const capMax = caps.length ? Math.min(...caps.map((c) => c.max)) : 10;
  const flags = aiUsed ? safetyFlags(o) : [];

  let score = round1(Math.min(raw, capMax));
  let verdict: Verdict;
  if (flags.length) {
    verdict = "not_allowed";
    score = Math.min(score, 1);
  } else if (score < 5 || caps.some((c) => c.blocks)) verdict = "dont_use";
  else if (score < 7) verdict = "okay";
  else verdict = "great";

  const verdictText = {
    great: "Great pick — use this photo",
    okay: "Usable, but it could do better",
    dont_use: "Don't use this photo",
    not_allowed: "Not allowed on DatePe",
  }[verdict];

  // Why not higher: biggest point losses first, plus any cap that held the score down.
  const lost = factors
    .map((f) => ({ f, lost: f.weight - f.points }))
    .filter((x) => x.lost >= 1.5 && x.f.weaknesses.length)
    .sort((a, b) => b.lost - a.lost);
  const whyNotHigher = [
    ...flags,
    ...caps
      .filter((c) => c.max < raw)
      .sort((a, b) => a.max - b.max)
      .map((c) => (c.max === capMax ? `Capped at ${c.max}/10: ${c.reason}` : `Also: ${c.reason}`)),
    ...lost.map((x) => `${x.f.label} (−${round1(x.lost / 10)}): ${x.f.weaknesses[0]}`),
  ];

  // Improvements: removing a cap first, then factor tips ranked by points they can win back.
  const improvements: Improvement[] = [];
  for (const c of caps.filter((c) => c.max < raw)) improvements.push({ tip: c.fix, factor: "Hard rule", gain: round1(raw - c.max) });
  for (const x of lost) for (const tip of x.f.tips.slice(0, 2)) {
    if (!improvements.some((i) => i.tip === tip)) improvements.push({ tip, factor: x.f.label, gain: round1(((x.lost / 10) * FIX_RECOVERY) / Math.min(2, x.f.tips.length)) });
  }
  improvements.sort((a, b) => b.gain - a.gain);

  const top3FactorGain = lost.slice(0, 3).reduce((s, x) => s + (x.lost / 10) * FIX_RECOVERY, 0);
  const projectedScore = flags.length ? score : round1(Math.min(9.8, Math.max(score, raw + top3FactorGain)));

  const strengths = factors.flatMap((f) => f.strengths);
  const headline = !aiUsed
    ? "Light, sharpness and size were checked. Add a GEMINI_API_KEY (free) for the face, expression, background and safety checks."
    : verdict === "not_allowed"
      ? flags[0]
      : verdict === "great"
        ? `Strong main photo. ${strengths[0] ?? ""}`
        : improvements[0]
          ? `Biggest win: ${improvements[0].tip}`
          : "Solid photo with small room to improve.";

  if (!aiUsed) {
    checks.push("AI vision check was off — face, expression, background and safety use neutral defaults. Only pixel checks (light, blur, size) are real.");
    // Don't show made-up strengths for things we could not actually see.
    for (const f of factors)
      if (["face", "expression", "background", "authenticity", "composition"].includes(f.id))
        f.strengths = f.strengths.filter((x) => x.startsWith("Recent photo") || x.startsWith("Portrait shape"));
  }
  const finalText = !aiUsed && verdict !== "dont_use" ? "Pixel checks only — not a full verdict" : verdictText;

  return { score, verdict: !aiUsed && verdict === "great" ? "okay" : verdict, verdictText: finalText, headline, factors, caps: caps.map((c) => c.reason), whyNotHigher, improvements: improvements.slice(0, 5), projectedScore, checks, aiUsed };
}

/** Bonus: rank several photos of the same user. Highest score first; ties broken by face, then sharpness. */
export function rankReports<T extends { report: Report }>(items: T[]): T[] {
  const pts = (r: Report, id: string) => r.factors.find((f) => f.id === id)?.points ?? 0;
  return [...items].sort(
    (a, b) => b.report.score - a.report.score || pts(b.report, "face") - pts(a.report, "face") || pts(b.report, "quality") - pts(a.report, "quality"),
  );
}

/** One sentence on why photo A beat photo B: the factor with the biggest gap. */
export function whyAhead(a: Report, b: Report): string {
  const diffs = a.factors.map((f, i) => ({ label: f.label, d: f.points - b.factors[i].points })).sort((x, y) => y.d - x.d);
  const top = diffs.filter((d) => d.d > 0.5).slice(0, 2);
  if (!top.length) return "Very close — mostly a tie-break on face visibility and sharpness.";
  return `Ahead on ${top.map((t) => `${t.label.toLowerCase()} (+${round1(t.d / 10)})`).join(" and ")}.`;
}

export const NEUTRAL_OBSERVATIONS: VisionObservations = {
  personCount: 1,
  mainFaceVisible: true,
  faceSize: "medium",
  faceCoveredBy: "none",
  eyeContact: true,
  expression: "neutral",
  framing: "head_and_shoulders",
  headTilt: "straight",
  pose: "natural",
  selfieType: "none",
  faceLighting: "ok",
  background: "neutral",
  heavyFilterOrEdit: false,
  looksAiOrStock: false,
  looksDated: false,
  isScreenshotOrMeme: false,
  textOverlay: false,
  safety: { nudityOrSexual: false, possibleMinor: false, weapon: false, drugs: false, violenceOrGore: false, hateSymbol: false },
  notes: "",
};
