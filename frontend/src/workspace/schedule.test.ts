import { describe, expect, it } from "vitest";
import { hourlyCronField, schedule } from "./schedule";

describe("hourly schedules", () => {
 it("anchors repeats at the selected time on each day", () => {
  expect(hourlyCronField(2,4)).toBe("2-23/4");
  expect(hourlyCronField(23,3)).toBe("23");
  expect(hourlyCronField(20,8)).toBe("20");
  expect(hourlyCronField(22,4)).toBe("22");
  expect(hourlyCronField(9,24)).toBe("9");
  expect(schedule({cron:"30 2-23/4 * * mon"})).toBe("Every 4 hours from 02:30 to 22:30 · Monday");
  for(const step of [0,25,59,1.5])expect(()=>hourlyCronField(2,step)).toThrow();
 });
});

describe("legacy schedule descriptions", () => {
 it.each([
  [{}, "Manual only"],
  [{interval:3600}, "Every 1 hour"],
  [{interval:120}, "Every 2 minutes"],
  [{cron:"0 2 * * mon-fri"}, "Monday through Friday at 02:00"],
  [{cron:"15 3 4 * *"}, "Day 4 of each month at 03:15"],
  [{cron:"*/5 * * * *"}, "Every 5 minutes"],
  [{cron:"*/45 * * * *"}, "At minutes 00 and 45 each hour"],
  [{cron:"0 */3 * * *"}, "Every 3 hours at :00"],
  [{cron:"0 2 * 1 *"}, "Advanced schedule"],
 ])("formats %j", (value,expected)=>expect(schedule(value)).toBe(expected));
});
