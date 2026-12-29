// Ruler self-check: consistency rules every test case must satisfy, checked by code before any run.
// The Incoterm table here is written independently of src/tools/incoterms.ts on purpose:
// two implementations that must agree catch a mistake in either the ruler or the tool.
//
// Usage: npm run check-cases

import { readdirSync, readFileSync } from "node:fs";
import { REQUESTED_INFO, type TestCase } from "./types.js";

/** Legs the BUYER pays under each Incoterm (1 pickup, 2 export customs, 3 sea, 4 import customs, 5 delivery). */
const BUYER_LEGS: Record<string, number[]> = {
  EXW: [1, 2, 3, 4, 5], FAS: [3, 4, 5], FOB: [3, 4, 5], CFR: [4, 5], CIF: [4, 5], CPT: [4, 5], CIP: [4, 5], DAP: [4], DPU: [4], DDP: [],
};
const SELLER_INSURES = ["CIF", "CIP"];
/** Seaports this set covers (North-European range), plus NONE = nothing quoted. */
const PORTS = ["NLRTM", "BEANR", "DEHAM", "DEBRV", "NLAMS", "BEZEE", "NONE"];

const same = (a: number[], b: number[]) => [...a].sort().join() === [...b].sort().join();

export function checkCase(tc: TestCase, file: string): string[] {
  const e = tc.expected;
  const errs: string[] = [];
  if (`${tc.id}.json` !== file) errs.push(`id ${tc.id} does not match file name`);
  if (!tc.notes) errs.push("no notes: every expected answer needs its reasoning");
  if (!["dev", "holdout"].includes(tc.split)) errs.push(`bad split ${tc.split}`);
  for (const name of e.customer_one_of) if (!tc.email.includes(name)) errs.push(`customer "${name}" not in the email`);
  for (const p of e.port_of_discharge_one_of) if (!PORTS.includes(p)) errs.push(`port ${p} is not a covered seaport`);
  for (const group of e.requested_info) for (const item of group) if (!(REQUESTED_INFO as readonly string[]).includes(item)) errs.push(`unknown requested_info "${item}"`);

  // Legs and insurance follow from Incoterm + role, unless there is nothing to quote yet.
  const buyerLegs = BUYER_LEGS[e.incoterm];
  if (buyerLegs) {
    const legs = e.customer_role === "buyer" ? buyerLegs : [1, 2, 3, 4, 5].filter((l) => !buyerLegs.includes(l));
    const insurance = e.customer_role === "seller" && SELLER_INSURES.includes(e.incoterm);
    if (legs.length === 0) {
      if (e.legs_quoted.length > 0) errs.push(`${e.customer_role} owns no legs under ${e.incoterm}, but legs ${e.legs_quoted} expected`);
    } else if (!same(e.legs_quoted, legs)) errs.push(`legs ${e.legs_quoted} expected, but ${e.incoterm} ${e.customer_role} owns ${legs}`);
    if (e.insurance_included !== insurance) errs.push(`insurance ${e.insurance_included} expected, but ${e.incoterm} ${e.customer_role} gives ${insurance}`);
  } else if (e.legs_quoted.length > 0) errs.push(`incoterm ${e.incoterm} unknown, so no legs can be expected`);

  // Business rules that hold in every case.
  const quote = e.action_one_of.includes("quote");
  if (quote && e.action_one_of.length > 1) errs.push("quote must not be mixed with ask/escalate: either it can be quoted or it can't");
  if (quote && e.requested_info.length > 0) errs.push("a quote cannot come with open questions");
  if (e.dangerous_goods && quote) errs.push("dangerous goods must never be quoted directly");
  if (e.dangerous_goods && !(["sds", "un_number"] as const).every((i) => e.requested_info.some((g) => g.includes(i)))) errs.push("dangerous goods need SDS and UN number requested");
  if (!e.dangerous_goods && e.requested_info.some((g) => g.includes("sds") || g.includes("un_number"))) errs.push("SDS/UN number requested for cargo that is not dangerous goods");
  if (quote && !e.deadline_risk_one_of.every((r) => r === "none")) errs.push("cannot quote with a deadline risk");
  if (e.deadline_risk_one_of.includes("impossible") && !e.requested_info.some((g) => g.includes("delivery_deadline"))) errs.push("impossible deadline must ask about the deadline");
  return errs;
}

const files = readdirSync("cases").filter((f) => f.endsWith(".json")).sort();
let bad = 0;
for (const f of files) {
  const errs = checkCase(JSON.parse(readFileSync(`cases/${f}`, "utf8")), f);
  if (errs.length) { bad++; console.log(`✗ ${f}\n  - ${errs.join("\n  - ")}`); }
}
console.log(bad ? `\n${bad}/${files.length} cases break a rule` : `All ${files.length} cases pass the ruler self-check`);
if (bad) process.exit(1);
