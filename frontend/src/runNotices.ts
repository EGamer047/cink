export type ObservedRun = { id: string; job_id: string; status: string };
export type RunStates = Record<string, string>;

const outcomes: Record<string, [string, string]> = {
  success: ["completed successfully.", "success"],
  analyzed: ["analysis completed.", "success"],
  error: ["failed. Open run details for more information.", "error"],
  cancelled: ["was cancelled.", "warning"],
  interrupted: ["was interrupted. Check run details.", "warning"],
};

export function detectRunNotices(runs: ObservedRun[], previous: RunStates | null) {
  const notices: Array<{ id: string; jobId: string; message: string; type: string }> = [];
  if (previous) for (const run of [...runs].reverse()) {
    const outcome = outcomes[run.status];
    if (outcome && previous[run.id] !== run.status) {
      notices.push({ id: run.id, jobId: run.job_id, message: outcome[0], type: outcome[1] });
    }
  }
  return { states: Object.fromEntries(runs.map(run => [run.id, run.status])), notices };
}
