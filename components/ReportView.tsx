"use client";
import type { Report } from "@/lib/types";

const VERDICT_CLASS: Record<Report["verdict"], string> = { great: "v-great", okay: "v-okay", dont_use: "v-bad", not_allowed: "v-bad" };

export function ScoreRing({ score, size = 132 }: { score: number; size?: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const tone = score >= 7 ? "var(--good)" : score >= 5 ? "var(--warn)" : "var(--bad)";
  return (
    <div className="ring" style={{ width: size, height: size }} aria-label={`Rating ${score} out of 10`}>
      <svg viewBox="0 0 120 120" width={size} height={size}>
        <circle cx="60" cy="60" r={r} stroke="var(--line)" strokeWidth="10" fill="none" />
        <circle
          cx="60" cy="60" r={r} stroke={tone} strokeWidth="10" fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - score / 10)} transform="rotate(-90 60 60)"
          className="ring-arc"
        />
      </svg>
      <div className="ring-label" style={{ fontSize: size / 8 }}>
        <span className="ring-score">{score}</span>
        <span className="ring-out">/10</span>
      </div>
    </div>
  );
}

export function ReportView({ report, previewUrl, compact }: { report: Report; previewUrl: string; compact?: boolean }) {
  const strengths = report.factors.flatMap((f) => f.strengths);
  return (
    <div className={`report ${compact ? "compact" : ""}`}>
      <div className="report-head">
        <img src={previewUrl} alt="Your uploaded photo" className="report-photo" />
        <div className="report-summary">
          <ScoreRing score={report.score} size={compact ? 96 : 132} />
          <div className={`verdict ${VERDICT_CLASS[report.verdict]}`}>{report.verdictText}</div>
          <p className="headline">{report.headline}</p>
        </div>
      </div>

      <section className="card">
        <h3>Score breakdown</h3>
        <ul className="bars">
          {report.factors.map((f) => {
            const pct = (f.points / f.weight) * 100;
            return (
              <li key={f.id}>
                <div className="bar-top">
                  <span>{f.label}</span>
                  <span className="muted">{f.points} / {f.weight}</span>
                </div>
                <div className="bar"><div className={`bar-fill ${pct >= 75 ? "good" : pct >= 50 ? "warn" : "bad"}`} style={{ width: `${pct}%` }} /></div>
              </li>
            );
          })}
        </ul>
      </section>

      <div className="grid2">
        <section className="card">
          <h3>What works</h3>
          {strengths.length ? (
            <ul className="list good">{strengths.map((s) => <li key={s}>{s}</li>)}</ul>
          ) : <p className="muted">Not much yet — see the tips.</p>}
        </section>
        <section className="card">
          <h3>Why it's {report.score}/10 and not higher</h3>
          {report.whyNotHigher.length ? (
            <ul className="list bad">{report.whyNotHigher.map((s) => <li key={s}>{s}</li>)}</ul>
          ) : <p className="muted">Nothing is holding it back — every factor scored at or near the top, which is why it earns {report.score}/10.</p>}
        </section>
      </div>

      {report.verdict !== "not_allowed" && report.improvements.length > 0 && (
        <section className="card improve">
          <div className="improve-head">
            <h3>How to improve</h3>
            <span className="projection">{report.score} → <b>~{report.projectedScore}</b>/10</span>
          </div>
          <ol className="tips">
            {report.improvements.map((i) => (
              <li key={i.tip}>
                <span>{i.tip}</span>
                <span className="gain">+{i.gain}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {report.checks.length > 0 && (
        <details className="card checks">
          <summary>How we checked the AI ({report.checks.length})</summary>
          <ul className="list">{report.checks.map((c) => <li key={c}>{c}</li>)}</ul>
        </details>
      )}
    </div>
  );
}
