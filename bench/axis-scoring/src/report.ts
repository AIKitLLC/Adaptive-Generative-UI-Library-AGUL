import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AllProbesResult } from './probes.js';
import { gradeFromPercent, round2, type AxisResult, type LevelResult } from './scoring-math.js';

export interface AxisScorecardMetadata {
  date: string;
  isoTimestamp: string;
  commitSha: string;
  branch: string;
  tag: string;
  stressReportPath: string;
  stressReportCommit: string;
  stressReportDate: string;
  nodeVersion: string;
  machine: {
    platform: string;
    release: string;
    arch: string;
    cpuModel: string;
    cpuCores: number;
    totalMemGb: number;
  };
  comparedAgainst?: string;
}

export interface AxisScorecardReport {
  metadata: AxisScorecardMetadata;
  summary: {
    totalScore: number;
    maxScore: 3600;
    percent: number;
    grade: string;
    lowestAxes: Array<{ id: string; level: number; name: string; score: number; summaryMetric: string }>;
  };
  levels: LevelResult[];
  probes: AllProbesResult;
  comparison?: {
    baselineTag: string;
    baselineTotal: number;
    totalDelta: number;
    percentDelta: number;
    levelDeltas: Array<{ level: number; name: string; before: number; after: number; delta: number }>;
    axisDeltas: Array<{ id: string; name: string; before: number; after: number; delta: number }>;
  };
}

export function buildScorecardReport(
  metadata: AxisScorecardMetadata,
  levels: LevelResult[],
  probes: AllProbesResult,
  baseline?: AxisScorecardReport,
): AxisScorecardReport {
  const allAxes: AxisResult[] = levels.flatMap((l) => [...l.axes]);
  const totalScore = round2(levels.reduce((acc, l) => acc + l.score, 0));
  const percent = round2((totalScore / 3600) * 100);
  const grade = gradeFromPercent(percent);

  const lowestAxes = [...allAxes]
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id))
    .slice(0, 12)
    .map((a) => ({
      id: a.id,
      level: a.level,
      name: a.name,
      score: a.score,
      summaryMetric: a.summaryMetric,
    }));

  let comparison: AxisScorecardReport['comparison'];
  if (baseline) {
    const baseAxisMap = new Map<string, AxisResult>();
    for (const lvl of baseline.levels) {
      for (const ax of lvl.axes) baseAxisMap.set(ax.id, ax);
    }
    const baseLevelMap = new Map<number, LevelResult>(baseline.levels.map((l) => [l.level, l]));
    comparison = {
      baselineTag: baseline.metadata.tag,
      baselineTotal: baseline.summary.totalScore,
      totalDelta: round2(totalScore - baseline.summary.totalScore),
      percentDelta: round2(percent - baseline.summary.percent),
      levelDeltas: levels.map((l) => {
        const before = baseLevelMap.get(l.level)?.score ?? 0;
        return { level: l.level, name: l.name, before, after: l.score, delta: round2(l.score - before) };
      }),
      axisDeltas: allAxes.map((a) => {
        const before = baseAxisMap.get(a.id)?.score ?? 0;
        return { id: a.id, name: a.name, before, after: a.score, delta: round2(a.score - before) };
      }),
    };
  }

  return {
    metadata,
    summary: {
      totalScore,
      maxScore: 3600,
      percent,
      grade,
      lowestAxes,
    },
    levels,
    probes,
    ...(comparison ? { comparison } : {}),
  };
}

function fmtDelta(d: number): string {
  return d > 0 ? `+${d.toFixed(2)}` : d.toFixed(2);
}

export function formatScorecardMarkdown(report: AxisScorecardReport): string {
  const m = report.metadata;
  const s = report.summary;
  const lines: string[] = [];

  lines.push(`# AGUL 36-Axis Multi-Level Scorecard (${m.tag})`);
  lines.push('');
  lines.push('## Overall Summary');
  lines.push('');
  lines.push(
    `- **Total Score**: **${s.totalScore.toFixed(2)} / ${s.maxScore}** (**${s.percent.toFixed(2)}%**, Grade **${s.grade}**)`,
  );
  if (report.comparison) {
    lines.push(
      `- **Delta vs \`${report.comparison.baselineTag}\`**: **${fmtDelta(report.comparison.totalDelta)} pts** (${fmtDelta(report.comparison.percentDelta)}%)`,
    );
  }
  lines.push(`- **Date**: ${m.isoTimestamp}`);
  lines.push(`- **Commit**: \`${m.commitSha}\` (branch \`${m.branch}\`)`);
  lines.push(`- **Stress Input**: \`${m.stressReportPath}\` (commit \`${m.stressReportCommit}\`, date ${m.stressReportDate})`);
  lines.push(
    `- **Machine**: ${m.machine.cpuModel} (${m.machine.cpuCores} cores, ${m.machine.totalMemGb} GB RAM, ${m.machine.platform} ${m.machine.release} ${m.machine.arch})`,
  );
  lines.push(`- **Node**: ${m.nodeVersion}`);
  lines.push('');

  lines.push('## Level Subtotals');
  lines.push('');
  if (report.comparison) {
    lines.push('| Level | Category | Before | After | Δ | % |');
    lines.push('| ---: | --- | ---: | ---: | ---: | ---: |');
    const deltaMap = new Map(report.comparison.levelDeltas.map((d) => [d.level, d]));
    for (const lvl of report.levels) {
      const d = deltaMap.get(lvl.level);
      lines.push(
        `| L${lvl.level} | ${lvl.name} | ${d ? d.before.toFixed(2) : '-'} | **${lvl.score.toFixed(2)}** / 600 | ${d ? fmtDelta(d.delta) : '-'} | ${lvl.percent.toFixed(2)}% |`,
      );
    }
  } else {
    lines.push('| Level | Category | Score | % |');
    lines.push('| ---: | --- | ---: | ---: |');
    for (const lvl of report.levels) {
      lines.push(`| L${lvl.level} | ${lvl.name} | **${lvl.score.toFixed(2)}** / 600 | ${lvl.percent.toFixed(2)}% |`);
    }
  }
  lines.push('');

  lines.push('## Priority Optimization Targets (Lowest-Scoring Axes)');
  lines.push('');
  lines.push('| Rank | Axis | Name | Score / 100 | Measured Summary |');
  lines.push('| ---: | --- | --- | ---: | --- |');
  s.lowestAxes.forEach((a, idx) => {
    lines.push(`| ${idx + 1} | **${a.id}** | ${a.name} | **${a.score.toFixed(2)}** | ${a.summaryMetric} |`);
  });
  lines.push('');

  const axisDeltaMap = report.comparison
    ? new Map(report.comparison.axisDeltas.map((d) => [d.id, d]))
    : null;

  for (const lvl of report.levels) {
    lines.push(`## Level ${lvl.level}: ${lvl.name} (${lvl.score.toFixed(2)} / 600 — ${lvl.percent.toFixed(2)}%)`);
    lines.push('');
    if (axisDeltaMap) {
      lines.push('| Axis | Name | Before | After | Δ | Measured Values | Formula |');
      lines.push('| --- | --- | ---: | ---: | ---: | --- | --- |');
      for (const ax of lvl.axes) {
        const d = axisDeltaMap.get(ax.id);
        lines.push(
          `| **${ax.id}** | ${ax.name} | ${d ? d.before.toFixed(2) : '-'} | **${ax.score.toFixed(2)}** | ${d ? fmtDelta(d.delta) : '-'} | ${ax.summaryMetric} | ${ax.formula} |`,
        );
      }
    } else {
      lines.push('| Axis | Name | Score | Measured Values | Formula |');
      lines.push('| --- | --- | ---: | --- | --- |');
      for (const ax of lvl.axes) {
        lines.push(`| **${ax.id}** | ${ax.name} | **${ax.score.toFixed(2)}** | ${ax.summaryMetric} | ${ax.formula} |`);
      }
    }
    lines.push('');
  }

  // Probe Diagnostic Findings (for actionable debugging by core-opt / ui-opt / verifier)
  const { securityAndHostile: sec, chatStateAndTransport: chat, parserEquivAndLean: par } = report.probes;
  lines.push('## Live Probe Diagnostics');
  lines.push('');
  lines.push(
    `- **Lean 4 Proof**: exists=${par.leanFileExists}, theorems=[${par.leanTheoremsFound.join(', ')}], sorry=${par.leanSorryCount}, axiom=${par.leanAxiomCount}, leanCLI=${par.leanCliAvailable ? (par.leanCliPassed ? 'PASS' : 'FAIL') : 'not installed on host'}`,
  );
  lines.push(
    `- **URL Sanitization Failures (${sec.urlFailures.length})**: ${sec.urlFailures.length === 0 ? 'none' : sec.urlFailures.join('; ')}`,
  );
  lines.push(
    `- **Custom Tag / Attr Hygiene Failures (${sec.customTagFailures.length})**: ${sec.customTagFailures.length === 0 ? 'none' : sec.customTagFailures.join('; ')}`,
  );
  lines.push(
    `- **Raw HTML / XSS Vector Failures (${sec.rawHtmlFailures.length})**: ${sec.rawHtmlFailures.length === 0 ? 'none' : sec.rawHtmlFailures.join('; ')}`,
  );
  lines.push(
    `- **SSE / UTF-8 Failures (${chat.sseUtf8Failures.length})**: ${chat.sseUtf8Failures.length === 0 ? 'none' : chat.sseUtf8Failures.join('; ')}`,
  );
  lines.push('');

  return lines.join('\n') + '\n';
}

export function writeScorecardFiles(
  repoRoot: string,
  report: AxisScorecardReport,
  suffix?: string,
): { jsonPath: string; mdPath: string } {
  const outDir = resolve(repoRoot, 'bench/results');
  mkdirSync(outDir, { recursive: true });
  const baseName = suffix
    ? `${report.metadata.date}-${report.metadata.commitSha}-${suffix}-axis-scorecard`
    : `${report.metadata.date}-${report.metadata.commitSha}-axis-scorecard`;
  const jsonPath = resolve(outDir, `${baseName}.json`);
  const mdPath = resolve(outDir, `${baseName}.md`);
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
  writeFileSync(mdPath, formatScorecardMarkdown(report), 'utf8');
  return { jsonPath, mdPath };
}
