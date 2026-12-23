import {describe, expect, it} from "vitest";
import {canOpenPage, settingsTabsForRole} from "./access";
describe("role navigation",()=>{
 it("restricts management and settings while allowing profiles",()=>{
  expect(canOpenPage("general","users","")).toBe(false);
  expect(canOpenPage("network","users","")).toBe(false);
  expect(canOpenPage("general","directories","")).toBe(false);
  expect(canOpenPage("network","directories","")).toBe(true);
  expect(canOpenPage("general","settings","#general")).toBe(false);
  expect(canOpenPage("general","settings","#profile")).toBe(true);
  expect(canOpenPage("admin","users","")).toBe(true);
  expect(canOpenPage(undefined,"users","")).toBe(false);
 });
 it("never exposes administrative settings while the role is unknown or restricted",()=>{
  for(const role of [undefined,"general","network","unknown"]) {
   expect(settingsTabsForRole(role)).toEqual(role==="general"||role==="network"?["Profile","Theme"]:["Profile"]);
  }
  expect(settingsTabsForRole("admin")).toContain("Backups");
 });
});
