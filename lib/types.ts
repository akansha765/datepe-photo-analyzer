// Shared types between the browser, the API route and the scoring engine.

/** Numbers we measure ourselves from the pixels (in the browser, no AI). */
export interface PixelMetrics {
  width: number; // original width in px
  height: number; // original height in px
  megapixels: number;
  aspectRatio: number; // width / height
  meanLuma: number; // 0-255 average brightness
  contrast: number; // std-dev of brightness, 0-128
  clippedHighlights: number; // share of pixels > 245 (0-1)
  crushedShadows: number; // share of pixels < 10 (0-1)
  sharpness: number; // variance of Laplacian on a 512px grayscale copy
  takenAt?: string | null; // capture date from the photo's EXIF data, if the file has it (YYYY-MM-DD)
}

/**
 * What the vision model is allowed to tell us. Only observations — never a score
 * and never anything about how attractive the person is.
 */
export interface VisionObservations {
  personCount: number;
  mainFaceVisible: boolean;
  faceSize: "none" | "small" | "medium" | "large";
  faceCoveredBy: "none" | "sunglasses" | "mask" | "hand" | "hat_or_shadow" | "hair" | "other";
  eyeContact: boolean;
  expression: "smile" | "relaxed" | "neutral" | "serious" | "unclear";
  framing: "close_up" | "head_and_shoulders" | "half_body" | "full_body" | "no_person";
  headTilt: "straight" | "slight" | "strong";
  pose: "natural" | "stiff" | "awkward";
  selfieType: "none" | "arm_length" | "mirror";
  faceLighting: "good" | "ok" | "poor";
  background: "clean" | "neutral" | "busy" | "distracting";
  heavyFilterOrEdit: boolean;
  looksAiOrStock: boolean;
  looksDated: boolean; // old camera quality / clearly old photo
  isScreenshotOrMeme: boolean;
  textOverlay: boolean;
  safety: {
    nudityOrSexual: boolean;
    possibleMinor: boolean;
    weapon: boolean;
    drugs: boolean;
    violenceOrGore: boolean;
    hateSymbol: boolean;
  };
  notes: string; // one short neutral sentence about the photo
}

export type Verdict = "great" | "okay" | "dont_use" | "not_allowed";

export interface FactorResult {
  id: string;
  label: string;
  weight: number; // max points out of 100
  points: number; // points earned
  strengths: string[];
  weaknesses: string[];
  tips: string[];
}

export interface Improvement {
  tip: string;
  factor: string;
  gain: number; // estimated points out of 10
}

export interface Report {
  score: number; // 0-10, one decimal
  verdict: Verdict;
  verdictText: string;
  headline: string;
  factors: FactorResult[];
  caps: string[]; // hard rules that limited the score
  whyNotHigher: string[];
  improvements: Improvement[];
  projectedScore: number; // score if the top tips are applied
  checks: string[]; // where we checked / corrected the AI against our own measurements
  aiUsed: boolean;
}
