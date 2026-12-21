import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RunMetrics } from "./index";

describe("run metrics",()=>{
 const progress={
  mode:"sync",start:1700000000,elapsed:15,files:10,completed:4,
  bytes_done:512,bytes_planned:1024,bytes_total:2048,
  planned_files:8,transferred_files:4,skipped_files:2,failed_files:0,
  verification_total:1024,verification_bytes:256,
  currents:[{path:"example.txt",status:"Verifying",verify_done:100,verify_total:200}],
  items:[{path:"example.txt",status:"Transferred",size:1024}]
 };
 it("renders live sync metrics and active verification",()=>{
  const html=renderToStaticMarkup(<RunMetrics progress={progress} live/>);
  expect(html).toContain("Full sync progress");
  expect(html).toContain("Verification reads");
  expect(html).toContain("Active files");
  expect(html).toContain("Verifying");
  expect(html).toContain("Awaiting transfer");
  expect(html).toContain("transfer-bar moving");
 });
 it("uses the same layout for analysis with planned counts and no moving copy bars",()=>{
  const html=renderToStaticMarkup(<RunMetrics progress={{...progress,mode:"analysis",verification_total:0,currents:[]}} live/>);
  expect(html).toContain("Full sync progress");
  expect(html).toContain("Planned");
  expect(html).not.toContain("Awaiting transfer");
  expect(html).not.toContain("transfer-bar moving");
 });
 it("renders completed metrics without animated bars and handles older runs",()=>{
  expect(renderToStaticMarkup(<RunMetrics progress={progress}/>)).not.toContain("transfer-bar moving");
  expect(renderToStaticMarkup(<RunMetrics summary={{downloaded:3}}/>)).toContain("Detailed measurements were unavailable");
 });
});
