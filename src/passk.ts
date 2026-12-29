// Consistency over repeated runs. A model at temperature 0 is still not deterministic, so a
// case that passes once may fail the next time. With k runs per case we report:
// - pass rate: share of all runs that passed (what a single run scores on average)
// - pass^k:    share of cases that passed ALL k runs (what you can rely on every time)
// - inconsistent cases: passed some runs, failed others
// The gap between pass rate and pass^k is the reliability problem a single run hides.

export interface CaseRuns {
  id: string;
  passes: number; // runs that passed every check
  k: number; // runs made
}

export interface Consistency {
  cases: number;
  runs: number;
  passedRuns: number;
  passRate: number; // passedRuns / runs
  allPass: number; // cases with passes === k
  passK: number; // allPass / cases
  inconsistent: string[]; // 0 < passes < k
  neverPass: string[]; // passes === 0
}

export function consistency(rows: CaseRuns[]): Consistency {
  const runs = rows.reduce((s, r) => s + r.k, 0);
  const passedRuns = rows.reduce((s, r) => s + r.passes, 0);
  const allPass = rows.filter((r) => r.k > 0 && r.passes === r.k).length;
  return {
    cases: rows.length,
    runs,
    passedRuns,
    passRate: runs ? passedRuns / runs : 0,
    allPass,
    passK: rows.length ? allPass / rows.length : 0,
    inconsistent: rows.filter((r) => r.passes > 0 && r.passes < r.k).map((r) => r.id),
    neverPass: rows.filter((r) => r.passes === 0).map((r) => r.id),
  };
}

/** Which attempt represents a case in reports: the first failing one, else the first. */
export function representativeAttempt(passed: boolean[]): number {
  const i = passed.indexOf(false);
  return i >= 0 ? i : 0;
}
