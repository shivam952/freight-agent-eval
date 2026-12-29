import assert from "node:assert/strict";
import { test } from "node:test";
import type { CheckResult } from "./checks.js";
import { eurAtRisk } from "./costs.js";

const fail = (box: string, expected: string, got: string): CheckResult => ({ box, pass: false, expected, got });
const pass = (box: string): CheckResult => ({ box, pass: true, expected: "", got: "" });

test("a missed dangerous-goods case costs the full hazard amount, summed with related checks", () => {
  const checks = [fail("dangerous_goods", "true", "false"), fail("action", "one of ask/escalate", "quote"), fail("requested_info", "sds AND un_number", "nothing"), pass("customer")];
  assert.equal(eurAtRisk(checks), 5000 + 400 + 100);
});

test("a dangerous-goods false alarm costs like a wrong action, not like a missed hazard", () => {
  const checks = [fail("dangerous_goods", "false", "true"), fail("action", "one of quote", "ask"), fail("requested_info", "nothing", "sds,un_number")];
  assert.equal(eurAtRisk(checks), 400 + 400 + 100);
});

test("passed checks cost nothing", () => {
  assert.equal(eurAtRisk([pass("dangerous_goods"), pass("legs_quoted")]), 0);
});
