// Runs in the browser. Measures the photo ourselves (no AI) and prepares a resized JPEG for the API.
import type { PixelMetrics } from "./types";

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read this image. Try a JPG or PNG."));
    img.src = url;
  });
}

function drawScaled(img: HTMLImageElement, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { c, ctx };
}

/**
 * Reads the capture date (DateTimeOriginal) from a JPEG's EXIF block, if present.
 * Small hand-written parser so we don't need a library. Returns "YYYY-MM-DD" or null.
 */
export function readExifDate(buf: ArrayBuffer): string | null {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null; // not a JPEG
  let off = 2;
  while (off + 4 < v.byteLength) {
    const marker = v.getUint16(off);
    const size = v.getUint16(off + 2);
    if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) {
      const tiff = off + 10; // after "Exif\0\0"
      const le = v.getUint16(tiff) === 0x4949;
      const u16 = (o: number) => v.getUint16(o, le);
      const u32 = (o: number) => v.getUint32(o, le);
      const readAscii = (o: number, n: number) => {
        let out = "";
        for (let i = 0; i < n && o + i < v.byteLength; i++) {
          const c = v.getUint8(o + i);
          if (!c) break;
          out += String.fromCharCode(c);
        }
        return out;
      };
      const findTag = (ifd: number, tag: number): number | null => {
        const n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12;
          if (u16(e) === tag) return e;
        }
        return null;
      };
      try {
        const ifd0 = tiff + u32(tiff + 4);
        let dateStr = "";
        const exifPtr = findTag(ifd0, 0x8769);
        if (exifPtr !== null) {
          const e = findTag(tiff + u32(exifPtr + 8), 0x9003); // DateTimeOriginal
          if (e !== null) dateStr = readAscii(tiff + u32(e + 8), 19);
        }
        if (!dateStr) {
          const e = findTag(ifd0, 0x0132); // DateTime (last modified) as fallback
          if (e !== null) dateStr = readAscii(tiff + u32(e + 8), 19);
        }
        const m = /^(\d{4}):(\d{2}):(\d{2})/.exec(dateStr);
        return m && m[1] !== "0000" ? `${m[1]}-${m[2]}-${m[3]}` : null;
      } catch {
        return null;
      }
    }
    if ((marker & 0xff00) !== 0xff00) break;
    off += 2 + size;
  }
  return null;
}

export async function analyzePixels(file: File): Promise<{ metrics: PixelMetrics; jpegBase64: string; previewUrl: string }> {
  const img = await loadImage(file);
  const takenAt = readExifDate(await file.slice(0, 256 * 1024).arrayBuffer());
  const { width, height } = { width: img.naturalWidth, height: img.naturalHeight };

  // 1) Brightness / contrast / sharpness on a 512px grayscale copy (same scale for every photo,
  //    so the sharpness numbers are comparable between photos).
  const { c, ctx } = drawScaled(img, 512);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const n = c.width * c.height;
  const gray = new Float32Array(n);
  let sum = 0, sumSq = 0, hi = 0, lo = 0;
  for (let i = 0; i < n; i++) {
    const y = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    gray[i] = y;
    sum += y;
    sumSq += y * y;
    if (y > 245) hi++;
    if (y < 10) lo++;
  }
  const mean = sum / n;
  const contrast = Math.sqrt(Math.max(0, sumSq / n - mean * mean));

  // Variance of the Laplacian — a standard, simple blur detector (low = blurry).
  let lSum = 0, lSq = 0, count = 0;
  const w = c.width;
  for (let y = 1; y < c.height - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = gray[i - w] + gray[i + w] + gray[i - 1] + gray[i + 1] - 4 * gray[i];
      lSum += lap;
      lSq += lap * lap;
      count++;
    }
  }
  const lMean = lSum / count;
  const sharpness = lSq / count - lMean * lMean;

  // 2) A 768px JPEG for the vision model (smaller = faster + cheaper).
  const big = drawScaled(img, 768);
  const jpegBase64 = big.c.toDataURL("image/jpeg", 0.85).split(",")[1];

  return {
    metrics: {
      width, height,
      megapixels: Math.round((width * height) / 1e4) / 100,
      aspectRatio: Math.round((width / height) * 1000) / 1000,
      meanLuma: Math.round(mean),
      contrast: Math.round(contrast),
      clippedHighlights: Math.round((hi / n) * 1000) / 1000,
      crushedShadows: Math.round((lo / n) * 1000) / 1000,
      sharpness: Math.round(sharpness),
      takenAt,
    },
    jpegBase64,
    previewUrl: img.src,
  };
}
