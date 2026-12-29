# freight-agent-eval

**An evaluation harness for AI agents that answer freight-forwarding emails — built to catch what silently breaks when the agent changes.**

AI agents that handle forwarders' inboxes change constantly: new prompts, new models, new code. Every change can quietly break correct handling of a tricky email — a misread Incoterm, an inland city used as a seaport, lithium batteries quoted as ordinary cargo. Usually the forwarder's operations team finds out first. This evaluation harness finds out before that: it runs an agent against realistic freight test cases, checks every answer against hand-reviewed ground truth, and reports what broke between versions and what it would cost.

## The short version

**Pass rate and € at risk rank agents differently.** A cheap model with tools passed more cases than a frontier model, but its one miss was the costliest kind: power banks quoted as normal cargo. **Routing** only that one judgment ("is this dangerous goods?") to a stronger model fixed it: **v6 passed 15/15 at $1.20 per 1,000 emails**. On 30 harder cases, run 5 times each, it passes **27/30 every time** — and the evaluation harness shows what routing costs: the stronger checker now raises a false alarm on magnets.

## Results on 30 cases (v6, 5 runs per case)

| | pass^5 (all 5 runs pass) | Pass rate (all runs) |
|---|---|---|
| Dev (25 cases) | 22/25 | 88% of 125 runs |
| Fresh holdout (5 cases, never used to build the agent) | **5/5** | 100% of 25 runs |
| Easy cases (5) | 5/5 | – |
| **All 30** | **27/30** | **90% of 150 runs** |

*Agent v6: `google/gemini-2.5-flash-lite` + tools + a dangerous-goods check by `anthropic/claude-haiku-4.5`, via OpenRouter, temperature 0. Illustrative € at risk: €1,800 per run over all 30 cases. Cost: $1.17 per 1,000 emails. Run: CI, 29 Dec 2026; the full run file is the committed baseline ([`baselines/v6.json`](baselines/v6.json)).*

No case passed in some runs and failed in others: at temperature 0 this agent's failures are systematic, not noise. That is what the consistency metric is for — it separates "the agent can't do this" from "the agent sometimes slips" — and it matters more for other models and settings. The three failures, each in 5 of 5 runs:

1. **False alarm on magnets (TC-025).** The stronger dangerous-goods checker says neodymium magnets are dangerous goods by sea; they are regulated for air only. The safety rule "if either model says dangerous goods, treat it as dangerous goods" turns that into a refused quote. Routing fixed the expensive miss and introduced a cheaper error — visible only because the test set includes safe cargo that sounds risky.
2. **Two missing fields, quoted anyway (TC-028).** No weight and no ready date: the agent quotes without asking. It handles each gap alone (TC-006, TC-012), and the guardrails only react to questions the model raises itself.
3. **A booking request answered with a quote (TC-029).** "Rates are fine, please book it" must go to a human: a booking commits the forwarder. The agent has no notion of actions it may not take.

These are left unfixed on purpose: this repository is about measuring, and a fix (v7) would be checked against the fresh holdout before anything else.

## How the agent got here (first 15 cases)

The agent was built step by step against the first 15 cases; each version was measured before the next change. Figures below are from November 2026, 15 cases, computed with the cost table of the time. A dangerous-goods false alarm was later re-priced (€5,000 → €400); that leaves the v0 → v6 figures unchanged (rechecked against the committed baselines and reports). The model comparison table was computed with the November table; its run files were not kept.

| Agent version | What changed | Dev cases | Easy cases | Held-out cases |
|---|---|---|---|---|
| v0 | One LLM call, no tools | 1/10 | 0/4 | 1/5 |
| v1 | + Incoterm rules tool | 6/10 | 4/4 | 2/5 |
| v2 | + guardrails in code | 7/10 | 4/4 | 2/5 |
| v3 | + seaport lookup | 8/10 | **3/4** (regression) | 2/5 |
| v4 | + grounded role step | 9/10 | 4/4 | 2/5 |
| v5 | + date/transit tool | **10/10** | **4/4** | **4/5** |
| v6 | + dangerous-goods check by a stronger model (Haiku 4.5) | **10/10** | **4/4** | **5/5** (holdout already spent) |

*Model: `google/gemini-2.5-flash-lite` via OpenRouter, temperature 0, 3 runs per version (identical results unless noted). Illustrative € at risk across all 15 cases: €17,550 (v0) → €5,500 (v5). See [`reports/v0-vs-v5.md`](reports/v0-vs-v5.md).*

Things the evaluation harness caught along the way:

1. **A one-line prompt change silently broke an easy case.** Adding "or UNKNOWN if the email doesn't say" to the Incoterm instruction made the agent call an FOB buyer the *seller* and quote the wrong legs. Reverting the line restored it (confirmed twice). The overall score barely moved.
2. **Adding one output field made the agent quote lithium-battery cargo as normal goods** — the most expensive failure in the set, introduced by a change to the answer format.
3. **A keyword check gave a false pass**: the reply "mentioned" pallets only because it echoed the customer's own words. Replaced with a structured field.
4. **A guardrail spread an upstream error**: the model asked for a safety data sheet for ceramic kitchenware, and the "don't quote while asking questions" guardrail dutifully blocked a valid quote.
5. **Adding the seaport tool re-broke an easy case** through buyer/seller confusion — fixed by a separate role step whose evidence must be quoted verbatim from the email.
6. **The one held-out failure is structural**: power banks *are* lithium batteries, the email never says so, the model doesn't notice — and guardrails can't catch what the model never flags. See [`reports/example-regression-v4-to-v3.md`](reports/example-regression-v4-to-v3.md) for what a blocked release looks like.

#### Cheap model + tools vs strong models

| Setup | Correct (of 15) | € at risk | Cost / 1,000 emails |
|---|---|---|---|
| Gemini 2.5 Flash-Lite, no tools (v0) | 2 | €17,150 | $0.14 |
| Claude Sonnet 5.5, no tools (v0) | 11 | €2,200 | $14.27 |
| Claude Sonnet 5.5 + tools (v5) | 12 | **€700** | $27.94 |
| **Gemini 2.5 Flash-Lite + tools (v5)** | **14** | €5,500 | **$0.51** |

Tools beat model size on pass rate and cost — but **pass rate and business risk rank differently**: the cheap model's single miss is the most expensive one (power banks quoted as normal cargo), which every strong model caught. **Routing fixes it:** keep the cheap model + tools for everything and send only "is this cargo dangerous goods?" to Claude Haiku 4.5 (v6): **15/15, €0 at risk, $1.20 per 1,000 emails**, no false alarms. Full table, GPT-5 mini and Gemini 3.1 Pro, findings and caveats: [`reports/model-comparison.md`](reports/model-comparison.md).

## How it works

| Part | File | Role |
|---|---|---|
| Test cases | [`cases/`](cases/) | 30 emails (5 easy, 25 traps) with expected answers and the reasoning behind them: hidden dangerous goods, cargo that sounds dangerous but isn't, inland destinations, missing information, impossible deadlines, a booking request. 5 are a fresh holdout. |
| Ruler self-check | [`src/cases.check.ts`](src/cases.check.ts) | Code checks every expected answer before any run: legs and insurance must follow from Incoterm + role (with its own Incoterm table, written independently of the agent's tool), dangerous goods are never quoted, a quote has no open questions, ports are real seaports. Runs in CI. |
| The plug | [`src/types.ts`](src/types.ts) | A fixed answer sheet every agent must return: customer, role, Incoterm, legs quoted, insurance, port of discharge, dangerous goods, action, deadline risk, requested info, reply. Any agent that returns it can be tested. |
| Checks | [`src/checks.ts`](src/checks.ts) | Deterministic comparisons with the expected answer — no LLM grading. Self-tested: a correct answer passes, a known-wrong one fails exactly one check. |
| Runner | [`src/run.ts`](src/run.ts) | Runs every case k times (`--runs k`) and reports pass^k (cases that pass all k runs), the pass rate over all runs, inconsistent cases, € at risk and cost per email. |
| Reference agent | [`src/agentV6.ts`](src/agentV6.ts) | Deliberately simple exam candidate: a cheap model plus three deterministic tools (Incoterm rules, seaport lookup, transit/deadline arithmetic), a grounded role step, guardrails, and one dangerous-goods check routed to a stronger model. Earlier versions are kept so their results stay reproducible. |
| Report & gate | [`src/report.ts`](src/report.ts) | Compares two runs case by case: regressions, fixes, inconsistent cases, guardrail interventions, € at risk. `--gate` fails if anything regresses or an easy case fails; with k runs, a case passes only if all k pass. |
| CI | [`.github/workflows/eval.yml`](.github/workflows/eval.yml) | Unit tests and the ruler self-check on every push and pull request; the full evaluation + gate when an `OPENROUTER_API_KEY` secret is set. A manual run takes `runs` (default 5) and uploads the run file. |

### How the expected answers are reviewed

1. Drafted with the reasoning written down (each case's `notes`).
2. Reviewed field by field by a person.
3. Checked by an independent agent that sees only the emails and the rules — never the expected answers — and fills in its own answer sheet; code compares the two. For the 15 new cases it agreed on every field in 14; the one difference was decided by a person and recorded.
4. Checked by code for internal consistency (the ruler self-check above).

The blind review also changed the ruler: it pointed out that some lithium batteries and paints can fall under lighter IMDG provisions. `dangerous_goods = true` therefore means *"treat as dangerous goods until the documents prove an exemption"* — asking for the safety data sheet and UN number is correct either way.

### Principles behind the design

- **The ruler must not move.** Correct answers are written and reviewed before any run. An LLM is never asked at test time what the right answer is.
- **Rules in code, judgment in the model.** Incoterm legs, which places are seaports and date arithmetic are deterministic tools; reading a messy email is the model's job.
- **Verify the judgment's evidence.** The buyer/seller decision must quote the email word for word; code checks the quote exists, otherwise the agent asks instead of guessing.
- **Score the model and the system separately.** With guardrails in place, the evaluation harness also scores the raw model answer and counts how often guardrails had to intervene — otherwise a worse model hides behind the guardrails.
- **Score errors by what they cost, in both directions.** Missing dangerous goods is a safety risk; flagging safe cargo delays a quote. They are priced differently.
- **One run is not a result.** Temperature 0 is not determinism, so every case runs k times and only "passes every time" counts as passed.
- **When a test fails, decide whether the agent or the ruler is wrong** — on domain logic, never to make results green. Every ruler change is recorded with its reason in the commit history.
- **Freeze the volatile world.** "Today" and transit times are fixed inputs, so a test can't fail because the calendar moved.
- **Held-out cases are used once.** The first holdout was revealed after the last tool was built and is now part of the dev set; the current holdout (TC-020, 021, 022, 026, 030) has not been used to change the agent.

## Applying this to your domain

The method is not specific to freight. It fits any agent whose output can be written as a structured answer sheet — insurance claims, invoice processing, support-ticket routing, KYC checks.

| What you replace | Freight example here |
|---|---|
| The answer sheet ([`src/types.ts`](src/types.ts)) | customer, role, Incoterm, legs, port, dangerous goods, action… |
| The test cases and their reviewed expected answers ([`cases/`](cases/)) | 30 forwarding emails with traps |
| The domain consistency rules ([`src/cases.check.ts`](src/cases.check.ts)) | "dangerous goods are never quoted" |
| The cost per failed check ([`src/costs.ts`](src/costs.ts)) | missed dangerous goods €5,000, false alarm €400 |

What stays: the plug, deterministic checks, k runs with pass^k, € at risk, the regression report, the CI gate and the review process. The domain part is the valuable part; the plumbing is small.

## Run it

```bash
npm install
npm test                                     # unit tests: tools, checks, guardrails, pass^k, costs
npm run check-cases                          # ruler self-check on every test case
OPENROUTER_API_KEY=... npm run eval -- --agent v6 --runs 5   # run the agent 5x per case (holdout details hidden)
npm run report -- baselines/v6.json runs/latest.json --gate  # compare with the baseline
```

`--agent v0` … `v6` selects a version; add a model id (e.g. `anthropic/claude-haiku-4.5`) or case ids (`TC-003`) to narrow a run.

## Limitations (honest ones)

- **Synthetic data.** The emails are realistic in style but written for this project, not taken from a real inbox, and not yet reviewed by a practitioner.
- **Small.** 30 cases, one workflow (quote requests), North-European destinations only.
- **The ruler and the agent come from the same project.** The test cases were drafted with an AI assistant and reviewed by a person and an independent model; the holdout was never used to tune the agent, but it was seen by the people who built it.
- **€ figures are illustrative assumptions** ([`src/costs.ts`](src/costs.ts)), useful for ranking failures, not as measured losses. Related checks often fail together, so one mistake can be counted more than once.
- **Domain rules are simplified** (e.g. FCA is treated as "ask for the named place"; transit times are a fixed range; IMDG exemptions are left to the documents). Check against the ICC Incoterms rules, the IMDG Code and current schedules before relying on them.
- **Guardrails don't rewrite the reply email**, so a corrected answer sheet can still come with a reply that reads like a quote.
- **CI runs each case once on push**; the 5-run measurement is a manual CI run.

## Next

- Trajectory checks: score the arguments the agent passes to its tools, not only its final answer.
- Run the agent behind an HTTP endpoint and schedule the evaluation, to catch silent model updates.
- Fault injection: tools that fail or return bad data; the agent must ask or escalate instead of guessing.
- A practitioner review of the test cases, and more email types (shipment exceptions, document mismatches, charges).
- A v7 that fixes the three systematic failures, checked against the fresh holdout.
