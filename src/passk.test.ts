import assert from "node:assert/strict";
import { test } from "node:test";
import { consistency, representativeAttempt } from "./passk.js";

test("pass rate and pass^k differ when a case is inconsistent", () => {
  const c = consistency([
    { id: "A", passes: 5, k: 5 },
    { id: "B", passes: 3, k: 5 },
    { id: "C", passes: 0, k: 5 },
    { id: "D", passes: 5, k: 5 },
  ]);
  assert.equal(c.runs, 20);
  assert.equal(c.passedRuns, 13);
  assert.equal(c.passRate, 13 / 20);
  assert.equal(c.allPass, 2);
  assert.equal(c.passK, 2 / 4);
  assert.deepEqual(c.inconsistent, ["B"]);
  assert.deepEqual(c.neverPass, ["C"]);
});

test("with k = 1, pass rate equals pass^k", () => {
  const c = consistency([
    { id: "A", passes: 1, k: 1 },
    { id: "B", passes: 0, k: 1 },
  ]);
  assert.equal(c.passRate, c.passK);
  assert.deepEqual(c.inconsistent, []);
});

test("empty input does not divide by zero", () => {
  const c = consistency([]);
  assert.equal(c.passRate, 0);
  assert.equal(c.passK, 0);
});

test("the representative attempt is the first failure, else the first run", () => {
  assert.equal(representativeAttempt([true, true, false, false]), 2);
  assert.equal(representativeAttempt([true, true]), 0);
  assert.equal(representativeAttempt([false]), 0);
});
