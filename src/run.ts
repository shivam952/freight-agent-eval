// Runner: load every test case, send it through the plug to an agent k times,
// check each answer sheet, print results and save the full run for later comparison.
//
// Usage: npm run eval -- [--agent v0|v1|v2|v3|v4|v5|v6] [--runs k] [--show-holdout] [model] [case-id ...]
//
// With --runs k (default 1) every case runs k times. A case counts as passed only if ALL
// k runs pass (pass^k); its top-level checks/output are the first failing run (else the
// first run), so the report and the CI gate apply that strict meaning automatically.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { makeReferenceAgent } from "./agent.js";
import { makeReferenceAgentV1 } from "./agentV1.js";
import { makeReferenceAgentV2 } from "./agentV2.js";
import { makeReferenceAgentV3 } from "./agentV3.js";
import { makeReferenceAgentV4 } from "./agentV4.js";
import { makeReferenceAgentV5 } from "./agentV5.js";
import { makeReferenceAgentV6 } from "./agentV6.js";
import { runChecks, type CheckResult } from "./checks.js";
import { eurAtRisk } from "./costs.js";
import { consistency, representativeAttempt, type Consistency } from "./passk.js";
import type { AgentOutput, TestCase } from "./types.js";
import { getUsage, resetUsage, type Usage } from "./usage.js";

const args = process.argv.slice(2);
const showHoldout = args.includes("--show-holdout");
const flagValue = (name: string) => (args.indexOf(name) >= 0 ? args[args.indexOf(name) + 1] : undefined);
const agentVersion = flagValue("--agent") ?? "v0";
const runs = Number(flagValue("--runs") ?? 1);
if (!Number.isInteger(runs) || runs < 1) throw new Error(`--runs must be a positive integer, got ${flagValue("--runs")}`);
const valueIdx = new Set(["--agent", "--runs"].flatMap((f) => (args.indexOf(f) >= 0 ? [args.indexOf(f), args.indexOf(f) + 1] : [])));
const rest = args.filter((a, i) => a !== "--show-holdout" && !valueIdx.has(i));
// Case ids look like "TC-001"; anything else is the model id.
const only = rest.filter((a) => /^TC-\d+$/i.test(a)).map((a) => a.toUpperCase());
const model = rest.find((a) => !/^TC-\d+$/i.test(a)) ?? "google/gemini-2.5-flash-lite";

const cases: TestCase[] = readdirSync("cases")
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(`cases/${f}`, "utf8")))
  .filter((tc: TestCase) => only.length === 0 || only.includes(tc.id));

const agent =
  agentVersion === "v6" ? makeReferenceAgentV6(model) : agentVersion === "v5" ? makeReferenceAgentV5(model) : agentVersion === "v4" ? makeReferenceAgentV4(model) : agentVersion === "v3" ? makeReferenceAgentV3(model) : agentVersion === "v2" ? makeReferenceAgentV2(model) : agentVersion === "v1" ? makeReferenceAgentV1(model) : makeReferenceAgent(model);

type Attempt = {
  output?: AgentOutput; checks: CheckResult[];
  rawChecks?: CheckResult[]; // the model's own answer, before guardrails
  usage?: Usage; ms?: number; error?: string;
};
type Result = Attempt & {
  id: string; trap: boolean; split: string;
  k: number; passes: number; // runs made, runs that passed every check
  attempts: Attempt[];
};
const results: Result[] = [];
const attemptOk = (a: Attempt) => !a.error && a.checks.length > 0 && a.checks.every((c) => c.pass);

console.log(`Agent: ${agent.name}${runs > 1 ? `, ${runs} runs per case` : ""}\n`);
for (const tc of cases) {
  const attempts: Attempt[] = [];
  for (let i = 0; i < runs; i++) {
    resetUsage();
    const started = Date.now();
    try {
      const output = await agent.run(tc.email);
      const checks = runChecks(output, tc.expected);
      const rawChecks = output.trace ? runChecks(output.trace.raw, tc.expected) : undefined;
      attempts.push({ output, checks, rawChecks, usage: getUsage(), ms: Date.now() - started });
    } catch (e) {
      attempts.push({ checks: [], error: String(e), usage: getUsage(), ms: Date.now() - started });
    }
  }
  const passedFlags = attempts.map(attemptOk);
  const rep = attempts[representativeAttempt(passedFlags)];
  const passes = passedFlags.filter(Boolean).length;
  const usage: Usage = attempts.reduce(
    (s, a) => ({ calls: s.calls + (a.usage?.calls ?? 0), prompt_tokens: s.prompt_tokens + (a.usage?.prompt_tokens ?? 0), completion_tokens: s.completion_tokens + (a.usage?.completion_tokens ?? 0), cost_usd: s.cost_usd + (a.usage?.cost_usd ?? 0) }),
    { calls: 0, prompt_tokens: 0, completion_tokens: 0, cost_usd: 0 },
  );
  const ms = attempts.reduce((s, a) => s + (a.ms ?? 0), 0) / attempts.length; // mean per run
  results.push({ id: tc.id, trap: tc.trap, split: tc.split, ...rep, usage, ms, k: runs, passes, attempts });

  if (tc.split === "holdout" && !showHoldout) continue; // details hidden: see the summary line
  const tag = tc.trap ? "[trap]" : "[easy]";
  if (rep.error) {
    console.log(`${tc.id} ${tag} ERROR${runs > 1 ? ` (${passes}/${runs} runs passed)` : ""} ${rep.error.slice(0, 200)}`);
    continue;
  }
  const failed = rep.checks.filter((c) => !c.pass);
  const label =
    runs === 1
      ? failed.length === 0 ? "PASS" : `FAIL (${failed.length}/${rep.checks.length} checks)`
      : passes === runs ? `PASS ${passes}/${runs} runs` : `FAIL ${passes}/${runs} runs passed`;
  console.log(`${tc.id} ${tag} ${label}  ${tc.title}`);
  for (const c of failed) console.log(`    ✗ ${c.box}: expected ${c.expected}, got ${c.got}`);
  for (const i of rep.output?.trace?.interventions ?? []) console.log(`    ⚙ guardrail: ${i}`);
}

const rows = (split?: string) => results.filter((r) => !split || r.split === split);
const cons = (rs: Result[]): Consistency => consistency(rs.map((r) => ({ id: r.id, passes: r.passes, k: r.k })));
const pct = (x: number) => `${Math.round(x * 100)}%`;
const line = (name: string, rs: Result[], details: boolean) => {
  const c = cons(rs);
  const rawOk = rs.filter((r) => (r.rawChecks ?? []).length > 0 && r.rawChecks!.every((x) => x.pass)).length;
  const raw = rs.some((r) => r.rawChecks) ? ` (model alone: ${rawOk}/${rs.length})` : "";
  if (runs === 1) return `${name}: ${c.allPass}/${c.cases} cases passed${raw}`;
  const flaky = c.inconsistent.length === 0 ? "none" : details ? c.inconsistent.join(", ") : `${c.inconsistent.length} (hidden)`;
  return `${name}: pass^${runs} ${c.allPass}/${c.cases} cases (all ${runs} runs pass) · pass rate ${pct(c.passRate)} of ${c.runs} runs · inconsistent: ${flaky}`;
};
const easy = results.filter((r) => !r.trap);
console.log(`\n${line("Dev", rows("dev"), true)} (easy: ${cons(easy).allPass}/${easy.length})`);
console.log(`${line("Holdout", rows("holdout"), showHoldout)}${showHoldout ? "" : " (details hidden; --show-holdout to reveal)"}`);
const totalRuns = results.reduce((s, r) => s + r.attempts.length, 0);
const cost = results.reduce((s, r) => s + (r.usage?.cost_usd ?? 0), 0);
const avgMs = results.reduce((s, r) => s + (r.ms ?? 0), 0) / Math.max(results.length, 1);
// € at risk per pass over the test set, averaged over the k runs (= the single-run figure when k = 1).
const eurPerRun = results.reduce((s, r) => s + r.attempts.reduce((t, a) => t + eurAtRisk(a.checks), 0) / r.attempts.length, 0);
console.log(`€ at risk (illustrative, average per run over all cases): €${Math.round(eurPerRun).toLocaleString("en-US")}`);
console.log(`Cost: $${cost.toFixed(4)} total for ${totalRuns} emails, $${((cost / Math.max(totalRuns, 1)) * 1000).toFixed(2)} per 1,000 emails; ${(avgMs / 1000).toFixed(1)} s per email`);
const corrected = results.filter((r) => r.attempts.some((a) => (a.output?.trace?.interventions.length ?? 0) > 0)).length;
if (results.some((r) => r.output?.trace)) console.log(`Guardrails corrected the model in ${corrected}/${results.length} cases (in at least one run)`);

mkdirSync("runs", { recursive: true });
const file = `runs/${new Date().toISOString().replace(/[:.]/g, "-")}_${agentVersion}_${model.replace(/\//g, "_")}${runs > 1 ? `_k${runs}` : ""}.json`;
writeFileSync(file, JSON.stringify({ agent: agent.name, model, runs, at: new Date().toISOString(), results }, null, 2));
copyFileSync(file, "runs/latest.json"); // stable path for CI and the report
console.log(`Saved ${file} (also runs/latest.json)`);
