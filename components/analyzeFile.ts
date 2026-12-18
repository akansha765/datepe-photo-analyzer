import { analyzePixels } from "@/lib/imageMetrics";
import type { Report, VisionObservations } from "@/lib/types";

export interface Analysis {
  id: string;
  name: string;
  previewUrl: string;
  report: Report;
  observations: VisionObservations | null;
  warning?: string;
}

export const MAX_BYTES = 15 * 1024 * 1024;
export const ACCEPT = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];

export function validateFile(file: File): string | null {
  if (!file.type.startsWith("image/")) return "That file isn't an image. Please upload a JPG, PNG or WebP.";
  if (file.size > MAX_BYTES) return "That photo is over 15 MB. Please pick a smaller one.";
  return null;
}

export async function analyzeFile(file: File, onStage?: (s: string) => void): Promise<Analysis> {
  onStage?.("Measuring light, sharpness and size…");
  const { metrics, jpegBase64, previewUrl } = await analyzePixels(file);
  onStage?.("Checking face, expression and background…");
  const res = await fetch("/api/analyze", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ image: jpegBase64, metrics }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Analysis failed");
  onStage?.("Building your report…");
  return { id: crypto.randomUUID(), name: file.name, previewUrl, report: data.report, observations: data.observations, warning: data.warning };
}
