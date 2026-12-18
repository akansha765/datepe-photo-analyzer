// Turns reports into a Markdown file — this is the "sample report" for the submission.
import type { Report } from "./types";

export function reportToMarkdown(r: Report, name = "Photo"): string {
  const lines = [
    `## ${name}: ${r.score}/10 — ${r.verdictText}`,
    "",
    `**Summary:** ${r.headline}`,
    "",
    "### Score breakdown",
    "| Factor | Points | Max |",
    "|---|---|---|",
    ...r.factors.map((f) => `| ${f.label} | ${f.points} | ${f.weight} |`),
    `| **Total** | **${Math.round(r.factors.reduce((s, f) => s + f.points, 0) * 10) / 10}** | **100** |`,
    "",
    "### Why this rating",
    "**Strengths**",
    ...r.factors.flatMap((f) => f.strengths).map((s) => `- ${s}`),
    "",
    "**Why not higher**",
    ...(r.whyNotHigher.length ? r.whyNotHigher.map((s) => `- ${s}`) : ["- Nothing major — this is close to the top."]),
    "",
    `### How to improve (could reach about ${r.projectedScore}/10)`,
    ...r.improvements.map((i, n) => `${n + 1}. ${i.tip} _(+${i.gain} · ${i.factor})_`),
    "",
  ];
  if (r.checks.length) lines.push("### How we checked the AI", ...r.checks.map((c) => `- ${c}`), "");
  return lines.join("\n");
}

export function compareToMarkdown(items: { name: string; report: Report; why: string }[]): string {
  return [
    "# Bonus: 3 photos ranked by likeability",
    "",
    "| Rank | Photo | Score | Verdict | Why it's here |",
    "|---|---|---|---|---|",
    ...items.map((it, i) => `| ${i + 1} | ${it.name} | ${it.report.score}/10 | ${it.report.verdictText} | ${it.why} |`),
    "",
    ...items.map((it) => reportToMarkdown(it.report, it.name)),
  ].join("\n");
}
