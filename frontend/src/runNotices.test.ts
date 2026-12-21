import { describe, expect, it } from "vitest";
import { detectRunNotices } from "./runNotices";

const run = (id: string, status: string) => ({ id, job_id: "job", status });

describe("run completion notifications", () => {
  it("establishes a baseline without announcing old runs", () => {
    expect(detectRunNotices([run("1", "success")], null)).toEqual({ states: { "1": "success" }, notices: [] });
  });
  it("announces all terminal outcomes, including runs that finish between polls", () => {
    const result = detectRunNotices([
      run("5", "cancelled"), run("4", "error"), run("3", "analyzed"), run("2", "success"), run("1", "running"),
    ], { "2": "running", "1": "running" });
    expect(result.notices.map(n => [n.id, n.type])).toEqual([
      ["2", "success"], ["3", "success"], ["4", "error"], ["5", "warning"],
    ]);
    expect(result.notices[1].message).toContain("analysis completed");
    expect(result.notices[3].message).toContain("cancelled");
  });
  it("does not repeat unchanged outcomes or announce running jobs", () => {
    expect(detectRunNotices([run("1", "success"), run("2", "running")], { "1": "success" }).notices).toEqual([]);
  });
});
