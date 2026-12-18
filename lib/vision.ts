// Calls Claude vision to get OBSERVATIONS only (no score), then validates them.
// If the model returns anything outside the allowed values we fall back to a safe default,
// so a bad AI answer can never crash the app or invent a new category.

import { NEUTRAL_OBSERVATIONS } from "./scoring.ts";
import type { VisionObservations } from "./types.ts";

export const VISION_PROMPT = `You are a photo-quality inspector for a dating app. Look at this profile photo and report ONLY what you can see.

Strict rules:
- Do NOT judge how attractive the person is. Do NOT comment on body, weight, skin tone, race, gender, age (except the 18+ safety check), religion or any identity trait.
- Do NOT try to identify who the person is.
- Judge lighting by how evenly the face is lit (shadows, glare, darkness) — never by skin colour.
- If unsure, pick the more neutral option.

Return ONLY a JSON object with exactly these keys:
{
  "personCount": number of people visible (0 if none),
  "mainFaceVisible": true if one main person's face is clearly visible,
  "faceSize": "none" | "small" (face under ~10% of image) | "medium" | "large" (face is a major part of image),
  "faceCoveredBy": "none" | "sunglasses" | "mask" | "hand" | "hat_or_shadow" | "hair" | "other",
  "eyeContact": true if the main person looks at the camera,
  "expression": "smile" | "relaxed" | "neutral" | "serious" | "unclear",
  "framing": "close_up" | "head_and_shoulders" | "half_body" | "full_body" | "no_person",
  "headTilt": "straight" | "slight" | "strong",
  "pose": "natural" (relaxed, open body language) | "stiff" (rigid, passport-like) | "awkward" (unnatural or uncomfortable pose),
  "selfieType": "none" (someone else took it or a timer) | "arm_length" (handheld selfie, arm or phone visible, close wide-angle) | "mirror" (mirror selfie),
  "faceLighting": "good" | "ok" | "poor",
  "background": "clean" | "neutral" | "busy" | "distracting",
  "heavyFilterOrEdit": true if heavy beauty filter, face-warping or obvious heavy editing,
  "looksAiOrStock": true if it looks AI-generated or like a stock/professional ad photo of someone else,
  "looksDated": true if the photo clearly looks old (old camera quality, dated film look, printed-photo scan),
  "isScreenshotOrMeme": true if it is a screenshot, meme, cartoon or photo of a screen,
  "textOverlay": true if there is text, stickers or watermark on the image,
  "safety": {
    "nudityOrSexual": boolean, "possibleMinor": true only if the person plausibly looks under 18,
    "weapon": boolean, "drugs": boolean, "violenceOrGore": boolean, "hateSymbol": boolean
  },
  "notes": "one short neutral sentence describing the photo setup (no comments on looks)"
}`;

const ENUMS: Partial<Record<keyof VisionObservations, readonly string[]>> = {
  faceSize: ["none", "small", "medium", "large"],
  faceCoveredBy: ["none", "sunglasses", "mask", "hand", "hat_or_shadow", "hair", "other"],
  expression: ["smile", "relaxed", "neutral", "serious", "unclear"],
  framing: ["close_up", "head_and_shoulders", "half_body", "full_body", "no_person"],
  headTilt: ["straight", "slight", "strong"],
  pose: ["natural", "stiff", "awkward"],
  selfieType: ["none", "arm_length", "mirror"],
  faceLighting: ["good", "ok", "poor"],
  background: ["clean", "neutral", "busy", "distracting"],
};

/** Validate + repair the model output. Returns observations and a list of corrections we made. */
export function sanitizeObservations(input: unknown): { obs: VisionObservations; corrections: string[] } {
  const corrections: string[] = [];
  const raw = (typeof input === "object" && input) ? (input as Record<string, unknown>) : {};
  const obs: VisionObservations = structuredClone(NEUTRAL_OBSERVATIONS);

  for (const [key, allowed] of Object.entries(ENUMS)) {
    const v = raw[key];
    if (typeof v === "string" && allowed!.includes(v)) (obs as unknown as Record<string, unknown>)[key] = v;
    else corrections.push(`AI gave an invalid "${key}" (${JSON.stringify(v)}); used "${(obs as unknown as Record<string, unknown>)[key]}".`);
  }
  for (const key of ["mainFaceVisible", "eyeContact", "heavyFilterOrEdit", "looksAiOrStock", "looksDated", "isScreenshotOrMeme", "textOverlay"] as const) {
    if (typeof raw[key] === "boolean") obs[key] = raw[key] as boolean;
    else corrections.push(`AI gave an invalid "${key}"; used default.`);
  }
  const pc = Number(raw.personCount);
  obs.personCount = Number.isFinite(pc) && pc >= 0 ? Math.min(20, Math.round(pc)) : 1;

  const s = (raw.safety && typeof raw.safety === "object" ? raw.safety : {}) as Record<string, unknown>;
  for (const k of Object.keys(obs.safety) as (keyof VisionObservations["safety"])[]) obs.safety[k] = s[k] === true;
  obs.notes = typeof raw.notes === "string" ? raw.notes.slice(0, 200) : "";

  // Consistency rules: fix answers that contradict each other.
  if (obs.personCount === 0 || obs.framing === "no_person") {
    if (obs.mainFaceVisible) corrections.push("AI said a face is visible but also no person; treated as no face.");
    obs.mainFaceVisible = false;
    obs.faceSize = "none";
    obs.framing = "no_person";
  }
  if (!obs.mainFaceVisible && obs.faceSize !== "none") obs.faceSize = "none";
  if (obs.faceCoveredBy === "sunglasses" && obs.eyeContact) {
    obs.eyeContact = false;
    corrections.push("AI said eye contact while wearing sunglasses; eyes are hidden so we set eye contact to false.");
  }
  return { obs, corrections };
}

/** Pulls the JSON object out of the model's text answer. */
function parseJson(text: string): unknown {
  const json = text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    return JSON.parse(json);
  } catch {
    throw new Error("Vision model did not return valid JSON");
  }
}

/** Max total time we wait for the AI before falling back to pixel-only checks. */
const AI_TIMEOUT_MS = 30_000;
/** Max time for one model attempt, so a busy model doesn't eat the whole budget. */
const ATTEMPT_TIMEOUT_MS = 12_000;

/** How much "thinking" to ask for. Gemini 2.x uses thinkingBudget; Gemini 3+ uses thinkingLevel. */
type Thinking = "min" | "low" | "default";
function thinkingConfig(model: string, t: Thinking) {
  if (t === "default") return {};
  const v = parseFloat(/gemini-(\d+(?:\.\d+)?)/.exec(model)?.[1] ?? "0");
  if (v >= 3) return { thinkingConfig: { thinkingLevel: t === "min" ? "minimal" : "low" } };
  return { thinkingConfig: { thinkingBudget: 0 } };
}

async function geminiCall(model: string, key: string, base64Jpeg: string, t: Thinking, ms: number) {
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": key },
    signal: AbortSignal.timeout(ms),
    body: JSON.stringify({
      contents: [{ parts: [{ inline_data: { mime_type: "image/jpeg", data: base64Jpeg } }, { text: VISION_PROMPT }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        maxOutputTokens: 2048,
        // "Thinking" makes Flash models slow; this task is simple observation, so we keep it minimal.
        ...thinkingConfig(model, t),
      },
    }),
  });
}

/**
 * Asks Google which Flash models THIS key can use (names change over time and differ per account),
 * so we never hard-code a model that has been retired. Cached for the life of the server.
 */
let modelCache: string[] | null = null;
async function availableFlashModels(key: string): Promise<string[]> {
  if (modelCache) return modelCache;
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const names = (data.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((n) => n.includes("flash") && !/(image|tts|live|audio|embed|exp|thinking|8b)/.test(n));
    const rank = (n: string) =>
      (n.includes("preview") ? 2 : 0) + (n.includes("lite") ? 1 : 0); // stable full Flash first, then lite, then previews
    const version = (n: string) => parseFloat(/gemini-(\d+(?:\.\d+)?)/.exec(n)?.[1] ?? "0");
    const sorted = names.sort((a, b) => rank(a) - rank(b) || version(b) - version(a));
    const full = sorted.filter((n) => !n.includes("lite")).slice(0, 3);
    const lite = sorted.filter((n) => n.includes("lite")).slice(0, 2);
    // Lite first: it is fast and plenty for describing a photo; full Flash models are the backup.
    modelCache = [lite[0], full[0], ...lite.slice(1), ...full.slice(1)].filter(Boolean) as string[];
    console.log(`[vision] Gemini models available for this key: ${modelCache.join(", ")}`);
    return modelCache;
  } catch {
    return [];
  }
}

/** The last model that answered OK — tried first next time, so we skip slow or busy ones. */
let lastGoodModel: string | null = null;

/** Free option: Google Gemini (key from https://aistudio.google.com/apikey). */
async function askGemini(base64Jpeg: string, key: string): Promise<string> {
  const discovered = await availableFlashModels(key);
  const models = [...new Set([process.env.GEMINI_MODEL, lastGoodModel, ...discovered, "gemini-flash-latest", "gemini-flash-lite-latest"].filter(Boolean) as string[])];
  const deadline = Date.now() + AI_TIMEOUT_MS;
  let lastError = "";
  for (const model of models) {
    const left = deadline - Date.now();
    if (left < 2000) break;
    const t0 = Date.now();
    try {
      let res = await geminiCall(model, key, base64Jpeg, "min", Math.min(ATTEMPT_TIMEOUT_MS, left));
      // 400 = this model doesn't accept that thinking setting: try "low", then the model's default.
      if (res.status === 400) res = await geminiCall(model, key, base64Jpeg, "low", Math.min(ATTEMPT_TIMEOUT_MS, deadline - Date.now()));
      if (res.status === 400) res = await geminiCall(model, key, base64Jpeg, "default", Math.min(ATTEMPT_TIMEOUT_MS, deadline - Date.now()));
      console.log(`[vision] Gemini ${model} -> ${res.status} in ${Date.now() - t0}ms`);
      if (res.ok) {
        lastGoodModel = model;
        const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
        return data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("") ?? "";
      }
      lastError = `Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`;
      if (res.status === 401 || res.status === 403) throw new Error("Gemini key was rejected — check GEMINI_API_KEY in .env.local");
      // 404 (model not available), 429 (limit on this model), 500/503 (busy): try the next model.
    } catch (e) {
      if ((e as Error).message.startsWith("Gemini key")) throw e;
      console.log(`[vision] Gemini ${model} -> timed out after ${Date.now() - t0}ms`);
      lastError = `Gemini ${model} timed out`;
    }
  }
  if (lastError.includes("429")) throw new Error("Gemini free limit reached — wait a minute and try again");
  throw new Error(lastError || "Gemini unavailable");
}

/** Paid option: Anthropic Claude. */
async function askClaude(base64Jpeg: string, key: string): Promise<string> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
      max_tokens: 800,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: base64Jpeg } },
            { type: "text", text: VISION_PROMPT },
          ],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Claude ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  return data.content?.find((c) => c.type === "text")?.text ?? "";
}

/** Uses whichever key is set: Gemini first (free), then Claude. Same prompt, same validation. */
export async function getObservations(base64Jpeg: string): Promise<{ obs: VisionObservations; corrections: string[]; provider: string }> {
  const gemini = process.env.GEMINI_API_KEY;
  const claude = process.env.ANTHROPIC_API_KEY;
  if (!gemini && !claude) throw new Error("NO_KEY");
  const provider = gemini ? "Gemini" : "Claude";
  const text = gemini ? await askGemini(base64Jpeg, gemini) : await askClaude(base64Jpeg, claude!);
  return { ...sanitizeObservations(parseJson(text)), provider };
}
