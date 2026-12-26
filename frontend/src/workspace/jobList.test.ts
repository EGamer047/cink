import { describe, expect, it } from "vitest"
import { selectJobPage } from "./jobList"

describe("sync job pages",()=>{
 const jobs=Array.from({length:103},(_,i)=>({name:`Job ${i}`,source_path:`/source/${i}`,dest_mount:"archive"}))
 it("keeps every job reachable and clamps pages after the list shrinks",()=>{
  expect(selectJobPage(jobs,"",0).items).toHaveLength(50)
  expect(selectJobPage(jobs,"",2).items).toHaveLength(3)
  expect(selectJobPage(jobs.slice(0,2),"",2).page).toBe(0)
 })
 it("searches names and locations without case sensitivity",()=>{
  expect(selectJobPage(jobs,"  ARCHIVE ",0).count).toBe(103)
  expect(selectJobPage(jobs,"job 102",0).items).toEqual([jobs[102]])
  expect(selectJobPage(jobs,"missing",0).count).toBe(0)
  expect(selectJobPage(jobs,"saved archive",0,50,()=>["Saved archive"]).count).toBe(103)
 })
 it("searches source and destination paths and labels without exposing restricted paths",()=>{
  const rows=[{name:"A",source_path:"/inbox/photos",dest_path:"/archive/2026"},{name:"B",source_path:"/private/secret",source_restricted:true}]
  expect(selectJobPage(rows,"PHOTOS",0).items).toEqual([rows[0]])
  expect(selectJobPage(rows,"archive/2026",0).items).toEqual([rows[0]])
  expect(selectJobPage(rows,"destination server",0,20,j=>j.name==="A"?["Destination Server"]:[]).items).toEqual([rows[0]])
  expect(selectJobPage(rows,"secret",0).count).toBe(0)
 })
 it("supports log page sizes and clamps after filtering",()=>{
  expect(selectJobPage(jobs,"",5,20).items).toHaveLength(3)
  expect(selectJobPage(jobs,"",1,100).items).toHaveLength(3)
  expect(selectJobPage(jobs,"job 102",5,20).page).toBe(0)
 })
})
