import {describe,expect,it} from "vitest";
import {renderToStaticMarkup} from "react-dom/server";
import {ConflictPolicyControl,normalizeConflictPolicy} from "./ConflictPolicyControl";

describe("conflict policy",()=>{
 it("normalizes missing and unknown policies to Location A",()=>{
  expect(normalizeConflictPolicy(undefined)).toBe("location_a");
  expect(normalizeConflictPolicy("unknown")).toBe("location_a");
  expect(normalizeConflictPolicy("location_b")).toBe("location_b");
  expect(normalizeConflictPolicy("newest")).toBe("newest");
 });
 it("shows all choices and explains the fallback and preservation",()=>{
  const html=renderToStaticMarkup(<ConflictPolicyControl value="newest" onChange={()=>{}}/>);
  expect(html).toContain('value="newest" selected=""');
  expect(html).toContain("Prefer Location A");
  expect(html).toContain("Prefer Location B");
  expect(html).toContain("conflict copy");
  expect(html).toContain("falls back to Location A");
 });
});
