"use client";
import { useEffect, useState } from "react";
import { Dropzone } from "@/components/Dropzone";
import { ReportView, ScoreRing } from "@/components/ReportView";
import { analyzeFile, validateFile, type Analysis } from "@/components/analyzeFile";
import { rankReports, whyAhead, WEIGHTS } from "@/lib/scoring";
import { compareToMarkdown, reportToMarkdown } from "@/lib/reportMarkdown";

type Mode = "single" | "compare";

function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
  a.download = name;
  a.click();
}

export default function Page() {
  const [mode, setMode] = useState<Mode>("single");
  return (
    <main className="shell">
      <header className="top">
        <div className="brand"><span className="logo">♥</span> DatePe</div>
        <span className="pill">Profile Photo Analyzer</span>
      </header>

      <section className="hero">
        <h1>Is this the right photo?</h1>
        <p>Get a verdict, a rating out of 10, and exactly what to change. We rate the <b>photo</b> — light, framing, clarity — never your looks.</p>
      </section>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={mode === "single"} className={mode === "single" ? "active" : ""} onClick={() => setMode("single")}>One photo</button>
        <button role="tab" aria-selected={mode === "compare"} className={mode === "compare" ? "active" : ""} onClick={() => setMode("compare")}>Compare 3 photos</button>
      </div>

      <HowWeScore />

      {mode === "single" ? <Single /> : <Compare />}

      <footer className="foot">No face recognition. Photos are analysed once and not stored.</footer>
    </main>
  );
}

const FACTOR_LABELS: Record<keyof typeof WEIGHTS, string> = {
  face: "Face visibility & clarity",
  expression: "Expression & eye contact",
  lighting: "Lighting",
  quality: "Sharpness & resolution",
  composition: "Pose, framing & dimensions",
  background: "Background",
  authenticity: "Looks real & recent",
};

function HowWeScore() {
  return (
    <details className="card how no-print">
      <summary>How we score — and keep it fair</summary>
      <div className="how-grid">
        <div>
          <h4>What counts (out of 100)</h4>
          <ul className="weights">
            {(Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).map((k) => (
              <li key={k}><span>{FACTOR_LABELS[k]}</span><b>{WEIGHTS[k]}</b></li>
            ))}
          </ul>
          <p className="muted small">Hard limits: group photo, sunglasses, mask, no visible face, screenshot, AI/stock image or heavy blur cap the score. Safety issues (nudity, weapons, drugs, violence, hate symbols, possible minor) block the photo.</p>
        </div>
        <div>
          <h4>Fairness</h4>
          <ul className="list">
            <li>We rate the <b>photo</b>, never the person — no scoring of looks, body, skin tone, gender, age or background.</li>
            <li>Lighting is judged by how even it is, not by skin colour.</li>
            <li>No face recognition and no identity guesses.</li>
            <li>The AI only describes what it sees. Our own rules — the same for everyone — set the score.</li>
          </ul>
        </div>
      </div>
    </details>
  );
}

function Loading({ preview, stage }: { preview?: string; stage: string }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="loading card">
      {preview && <div className="scan"><img src={preview} alt="" /><div className="scanline" /></div>}
      <div className="stage"><span className="spinner" aria-hidden /> {stage} <span className="muted">{secs}s</span></div>
    </div>
  );
}

function Single() {
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [preview, setPreview] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<Analysis>();

  async function run(files: File[]) {
    const file = files[0];
    if (!file) return;
    const err = validateFile(file);
    if (err) return setError(err);
    setError(undefined);
    setResult(undefined);
    setPreview(URL.createObjectURL(file));
    setBusy(true);
    try {
      setResult(await analyzeFile(file, setStage));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (busy) return <Loading preview={preview} stage={stage} />;
  return (
    <div className="stack">
      {!result && <Dropzone onFiles={run} title="Upload your profile photo" hint="Drag & drop or tap to choose · JPG, PNG or WebP" />}
      {error && <div className="error" role="alert">{error}</div>}
      {result && (
        <>
          {result.warning && <div className="warning">{result.warning}</div>}
          <ReportView report={result.report} previewUrl={result.previewUrl} />
          <div className="actions">
            <button className="btn ghost" onClick={() => setResult(undefined)}>Try another photo</button>
            <button className="btn ghost" onClick={() => download("datepe-photo-report.md", reportToMarkdown(result.report, result.name))}>Download .md</button>
            <button className="btn" onClick={() => window.print()}>Save report as PDF</button>
          </div>
        </>
      )}
    </div>
  );
}

function Compare() {
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState("");
  const [error, setError] = useState<string>();
  const [results, setResults] = useState<Analysis[]>();
  const [open, setOpen] = useState<string>();

  async function run(files: File[]) {
    if (files.length !== 3) return setError(`Please choose exactly 3 photos (you chose ${files.length}).`);
    const bad = files.map(validateFile).find(Boolean);
    if (bad) return setError(bad);
    setError(undefined);
    setBusy(true);
    try {
      let done = 0;
      setStage("Analysing 3 photos…");
      const all = await Promise.all(files.map((f) => analyzeFile(f).then((r) => (setStage(`Analysed ${++done} of 3…`), r))));
      setResults(rankReports(all));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (busy) return <Loading stage={stage} />;
  if (!results)
    return (
      <div className="stack">
        <Dropzone multiple onFiles={run} title="Upload 3 photos of yourself" hint="Select all 3 at once · we'll rate each and order them" />
        {error && <div className="error" role="alert">{error}</div>}
      </div>
    );

  const whys = results.map((r, i) => (i < results.length - 1 ? whyAhead(r.report, results[i + 1].report) : "Lowest of the three — see its tips."));
  return (
    <div className="stack">
      <div className="card">
        <h3>Your photos, most likeable first</h3>
        <ol className="ranking">
          {results.map((r, i) => (
            <li key={r.id} className={open === r.id ? "open" : ""}>
              <button className="rank-row" onClick={() => setOpen(open === r.id ? undefined : r.id)} aria-expanded={open === r.id}>
                <span className={`medal m${i + 1}`}>{i + 1}</span>
                <img src={r.previewUrl} alt="" className="thumb" />
                <span className="rank-text">
                  <b>{r.report.verdictText}</b>
                  <span className="muted">{whys[i]}</span>
                </span>
                <ScoreRing score={r.report.score} size={64} />
              </button>
              {open === r.id && <ReportView report={r.report} previewUrl={r.previewUrl} compact />}
            </li>
          ))}
        </ol>
        <p className="muted small">Tip: use #1 as your main photo. Tap any photo for its full breakdown.</p>
      </div>
      {results.some((r) => r.warning) && <div className="warning">{results.find((r) => r.warning)!.warning}</div>}
      <div className="card">
        <h3>Side-by-side</h3>
        <div className="table-wrap">
          <table className="cmp">
            <thead>
              <tr>
                <th>Factor</th>
                {results.map((r, i) => (
                  <th key={r.id}><img src={r.previewUrl} alt="" className="cmp-thumb" />#{i + 1}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {results[0].report.factors.map((f, fi) => {
                const vals = results.map((r) => r.report.factors[fi].points);
                const best = Math.max(...vals);
                return (
                  <tr key={f.id}>
                    <td>{f.label} <span className="muted">/{f.weight}</span></td>
                    {vals.map((v, i) => <td key={i} className={v === best && vals.some((x) => x !== best) ? "best" : ""}>{v}</td>)}
                  </tr>
                );
              })}
              <tr className="total">
                <td>Rating</td>
                {results.map((r) => <td key={r.id}>{r.report.score}/10</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div className="actions">
        <button className="btn ghost" onClick={() => setResults(undefined)}>Compare other photos</button>
        <button className="btn ghost" onClick={() => download("datepe-compare-report.md", compareToMarkdown(results.map((r, i) => ({ name: `#${i + 1} ${r.name}`, report: r.report, why: whys[i] }))))}>Download .md</button>
        <button className="btn" onClick={() => window.print()}>Save report as PDF</button>
      </div>
      <div className="print-only">
        {results.map((r, i) => (
          <div key={r.id} className="print-block">
            <h2>#{i + 1} — {r.report.score}/10 — {r.report.verdictText}</h2>
            <ReportView report={r.report} previewUrl={r.previewUrl} compact />
          </div>
        ))}
      </div>
    </div>
  );
}
