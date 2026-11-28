#!/usr/bin/env node
// Live test harness: runs the examples against TestingBot production and
// checks, through the TestingBot API, that every target ran in its own
// session, named and grouped as documented, and that no session was left
// running afterwards.
//
//   npm run build && npm run test:live
//   npm run test:live -- --web            only the browser targets
//   npm run test:live -- --mobile         only the device targets
//
// Credentials: TESTINGBOT_KEY / TESTINGBOT_SECRET, else ~/.testingbot.
// TESTINGBOT_PARALLEL (default 2) is how many sessions one `e2e run` may
// hold at once: a run keeps every device it leased until it ends, so a run
// with more targets than the plan's parallel sessions would wait on itself.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const parallel = Number(process.env.TESTINGBOT_PARALLEL ?? 2);
const api = process.env.TESTINGBOT_API_ENDPOINT ?? 'https://api.testingbot.com/v1';

const suites = [
  { name: 'web', dir: 'examples/web', targets: ['testingbot-chrome', 'testingbot-edge'] },
  { name: 'mobile', dir: 'examples/mobile', targets: ['android-emulator', 'android-real', 'ios-simulator', 'ios-real'] },
];

const only = process.argv.slice(2).map((arg) => arg.replace(/^--/, ''));
const selected = suites.filter((suite) => only.length === 0 || only.includes(suite.name));

function credentials() {
  const key = process.env.TESTINGBOT_KEY ?? process.env.TB_KEY;
  const secret = process.env.TESTINGBOT_SECRET ?? process.env.TB_SECRET;
  if (key && secret) return { key, secret };
  try {
    const [fileKey, fileSecret] = readFileSync(join(homedir(), '.testingbot'), 'utf8').trim().split(':');
    if (fileKey && fileSecret) return { key: fileKey, secret: fileSecret };
  } catch {
    // Reported below.
  }
  throw new Error('Set TESTINGBOT_KEY and TESTINGBOT_SECRET (or write key:secret to ~/.testingbot).');
}

const auth = credentials();
const authorization = `Basic ${Buffer.from(`${auth.key}:${auth.secret}`).toString('base64')}`;

async function getJson(path) {
  const response = await fetch(`${api}${path}`, { headers: { authorization }, signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`GET ${path}: HTTP ${response.status}`);
  return response.json();
}

/** Runs `e2e run` for some targets, streaming its output, and resolves to the run id and exit code. */
function e2eRun(dir, targets) {
  const args = ['e2e', 'run', ...targets.flatMap((target) => ['--target', target])];
  console.log(`\n$ (cd ${dir} && npx ${args.join(' ')})`);
  return new Promise((resolve, reject) => {
    const child = spawn('npx', args, { cwd: join(root, dir), env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, runId: /\brun ([0-9a-f-]{36})\b/.exec(stripVTControlCharacters(output))?.[1] }));
  });
}

/** The TestingBot sessions of one build, checked against the targets that ran in it. */
async function checkSessions(runId, targets) {
  const problems = [];
  const expected = new Set(targets.map((target) => `e2e-${runId}-${target}-1`));
  // The API lists the newest sessions first; the build's are among the last few dozen.
  const { data } = await getJson('/tests?count=50');
  const sessions = data.filter((session) => session.build === runId);
  for (const name of expected) {
    const session = sessions.find((candidate) => candidate.name === name);
    if (!session) problems.push(`no TestingBot session named ${name} in build ${runId}`);
    else if (session.state !== 'COMPLETE') problems.push(`session ${name} is still ${session.state}`);
    else console.log(`  ✓ ${name}: ${session.os} ${session.browser_version}, ${session.duration}s`);
  }
  for (const session of sessions) {
    if (!expected.has(session.name)) problems.push(`unexpected session ${session.name} in build ${runId}`);
  }
  return problems;
}

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const failures = [];
for (const suite of selected) {
  for (const targets of chunks(suite.targets, parallel)) {
    const label = `${suite.name}: ${targets.join(', ')}`;
    rmSync(join(root, suite.dir, '.e2e'), { recursive: true, force: true });
    const { code, runId } = await e2eRun(suite.dir, targets);
    // Keep each run's traces: the next run in the same directory replaces them.
    const results = join(root, suite.dir, '.e2e', 'results');
    const kept = join(root, 'e2e-results', `${suite.name}-${targets.join('+')}`);
    if (existsSync(results)) cpSync(results, kept, { recursive: true });
    if (code !== 0) failures.push(`${label}: e2e run exited with ${code}; traces in ${kept}`);
    if (!runId) {
      failures.push(`${label}: no run id in the output`);
      continue;
    }
    // TestingBot marks a session COMPLETE a few seconds after it ends.
    await new Promise((settle) => setTimeout(settle, 10_000));
    console.log(`\nTestingBot sessions of build ${runId}:`);
    for (const problem of await checkSessions(runId, targets)) failures.push(`${label}: ${problem}`);
  }
}

if (failures.length > 0) {
  console.error(`\n✗ live harness: ${failures.length} problem(s)\n${failures.map((failure) => `  - ${failure}`).join('\n')}`);
  process.exit(1);
}
console.log('\n✓ live harness: every target passed on TestingBot, each in its own completed session');
