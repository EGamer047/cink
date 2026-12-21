import { describe, expect, it } from "vitest";
import { schedule } from "./schedule";

describe("legacy schedule descriptions", () => {
 it.each([
  [{}, "Manual only"],
  [{interval:3600}, "Every 1 hour"],
  [{interval:120}, "Every 2 minutes"],
  [{cron:"0 2 * * mon-fri"}, "Monday through Friday at 02:00"],
  [{cron:"15 3 4 * *"}, "Day 4 of each month at 03:15"],
  [{cron:"*/5 * * * *"}, "Every 5 minutes"],
  [{cron:"0 */3 * * *"}, "Every 3 hours at :00"],
  [{cron:"0 2 * 1 *"}, "Advanced schedule"],
 ])("formats %j", (value,expected)=>expect(schedule(value)).toBe(expected));
});
