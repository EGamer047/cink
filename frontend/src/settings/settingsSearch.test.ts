import { describe,expect,it } from "vitest";
import { matchesSettings } from "./settingsSearch";

describe("settings search",()=>{
 it("matches all words regardless of case and order",()=>{
  expect(matchesSettings("Require identity verification for critical actions","CRITICAL identity")).toBe(true);
  expect(matchesSettings("Require identity verification","identity backups")).toBe(false);
 });
 it("treats an empty query as matching every section",()=>{
  expect(matchesSettings("Notifications","  ")).toBe(true);
 });
});
