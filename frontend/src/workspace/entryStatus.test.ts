import { describe, expect, it } from "vitest";
import { entryStatus, groupScanEntries, finalScanEntries } from "./entryStatus";
describe("legacy scan status presentation",()=>{
 it("marks only unfinished transfers cancelled in historical runs",()=>{
  const items=[{status:"Transferring"},{status:"Transferred"},{status:"Found"},{status:"Verifying"}];
  expect(finalScanEntries(items,true).map(i=>i.status)).toEqual(["Cancelled","Transferred","Found","Cancelled"]);
  expect(finalScanEntries(items,false)).toEqual(items);
  expect(items[0].status).toBe("Transferring");
  expect(entryStatus("Cancelled").tone).toBe("gold");
 });
 it.each([["Transferred","mint"],["Transferring","blue"],["Skipped","gold"],["Failed","red"],["Found","soft"],["Planned","soft"],["Preparing","soft"],["Verifying","soft"],["Unknown","soft"]])("%s uses %s", (status,tone)=>{
  expect(entryStatus(status).tone).toBe(tone);
 });
 it("uses case-insensitive colors and exact legacy grouping",()=>{
  expect(entryStatus("TRANSFERRED").tone).toBe("mint");
  expect(entryStatus("skipped").tone).toBe("gold");
  expect(entryStatus("skipped").skipped).toBe(false);
  expect(entryStatus(undefined).tone).toBe("soft");
  const items=[{status:"Found"},{status:"Skipped"},{status:"Transferred"}];
  expect(groupScanEntries(items,true)).toEqual([items[1]]);
  expect(groupScanEntries(items,false)).toEqual([items[2],items[0]]);
  expect(items).toHaveLength(3);
 });
});
