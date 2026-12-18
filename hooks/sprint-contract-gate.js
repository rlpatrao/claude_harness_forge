#!/usr/bin/env node

'use strict';


// Cleanup-plan Phase 2 (2026-07-21): fire-log instrumentation.
try { require('./lib/fire-log.js')('sprint-contract-gate'); } catch (_) {}

const fs = require('fs');
const path = require('path');

let input;
try {
  input = JSON.parse(fs.readFileSync('/dev/stdin', 'utf8'));
} catch (_) {
  process.exit(0);
}

const command = (input.tool_input && input.tool_input.command) || '';

// Only activate on git commit commands
if (!command.includes('git commit')) {
  process.exit(0);
}

// Find project root by walking up from script location to find .claude/
function findProjectDir(startDir) {
  let current = startDir;
  while (true) {
    const claudeDir = path.join(current, '.claude');
    if (fs.existsSync(claudeDir)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

const scriptDir = path.dirname(path.resolve(__filename));
const projectDir = findProjectDir(scriptDir) || process.cwd();

// Lean mode has no sprint contracts and no evaluator — nothing to enforce.
// Mode source of truth: project-manifest.json → execution.default_mode
// ("solo" is a legacy alias for "lean").
try {
  const manifest = JSON.parse(fs.readFileSync(path.join(projectDir, 'project-manifest.json'), 'utf8'));
  const mode = manifest.execution && manifest.execution.default_mode;
  if (mode === 'lean' || mode === 'solo') process.exit(0);
} catch (_) {
  // No/invalid manifest — fall through to contract-based enforcement.
}

// Read claude-progress.txt to find current_group
const progressFile = path.join(projectDir, 'claude-progress.txt');

let progressContent;
try {
  progressContent = fs.readFileSync(progressFile, 'utf8');
} catch (_) {
  // No progress file — exit 0
  process.exit(0);
}

// Extract current_group value
const groupMatch = progressContent.match(/^current_group:\s*(.+)$/m);
if (!groupMatch || !groupMatch[1].trim()) {
  process.exit(0);
}

const group = groupMatch[1].trim();

// Check if sprint-contracts/{group}.json exists
const contractFile = path.join(projectDir, 'sprint-contracts', `${group}.json`);

if (!fs.existsSync(contractFile)) {
  process.exit(0);
}

// Contract exists — check evaluator report for "VERDICT: PASS"
const reportFile = path.join(projectDir, 'specs', 'reviews', 'evaluator-report.md');

let reportContent;
try {
  reportContent = fs.readFileSync(reportFile, 'utf8');
} catch (_) {
  // Report doesn't exist — verdict is not PASS
  process.stderr.write(
    `BLOCKED: Sprint contract for group ${group} not satisfied. Run /evaluate first.\nFix: Run /evaluate to verify the sprint contract, then retry the commit.\n`
  );
  process.exit(2);
}

if (reportContent.includes('VERDICT: NOT_RUN')) {
  process.stderr.write(
    `BLOCKED: Evaluator could not run for group ${group} — prerequisites missing.\nThe evaluation was NOT_RUN (not PASS, not FAIL). Check evaluator-report.md for details.\nFix: Ensure project-manifest.json has non-null evaluation URLs and sprint contract exists.\n`
  );
  process.exit(2);
}

if (!reportContent.includes('VERDICT: PASS')) {
  process.stderr.write(
    `BLOCKED: Sprint contract for group ${group} not satisfied. Run /evaluate first.\nFix: Run /evaluate to verify the sprint contract, then retry the commit.\n`
  );
  process.exit(2);
}

process.exit(0);
