#!/usr/bin/env node
// Pull every bench run, its job and its steps from the GitHub API into results/runs.json.
// Usage: node scripts/collect.mjs <owner/repo>
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const repo = process.argv[2];
if (!repo) throw new Error('usage: collect.mjs <owner/repo>');
const api = (path) => JSON.parse(execFileSync('gh', ['api', path], { maxBuffer: 64 << 20 }).toString());

const runs = [];
for (let page = 1; ; page++) {
  const r = api(`repos/${repo}/actions/workflows/bench.yml/runs?per_page=100&page=${page}`);
  runs.push(...r.workflow_runs);
  if (r.workflow_runs.length < 100) break;
}

const out = [];
for (const run of runs) {
  const [, target, mode, tag] = run.display_title.split(' ');
  const jobs = api(`repos/${repo}/actions/runs/${run.id}/jobs?filter=all`).jobs;
  for (const job of jobs) {
    out.push({
      run_id: run.id,
      run_attempt: job.run_attempt,
      title: run.display_title,
      target,
      mode,
      tag: tag ?? '',
      head_sha: run.head_sha,
      run_created_at: run.created_at,
      job_created_at: job.created_at,
      job_started_at: job.started_at,
      job_completed_at: job.completed_at,
      status: job.status,
      conclusion: job.conclusion,
      runner_name: job.runner_name,
      labels: job.labels,
      steps: (job.steps ?? []).map((s) => ({
        name: s.name,
        conclusion: s.conclusion,
        started_at: s.started_at,
        completed_at: s.completed_at,
      })),
    });
  }
}
out.sort((a, b) => a.run_created_at.localeCompare(b.run_created_at));
mkdirSync('results', { recursive: true });
writeFileSync('results/runs.json', JSON.stringify(out, null, 2) + '\n');
console.log(`wrote ${out.length} jobs from ${runs.length} runs to results/runs.json`);
