import { describe,expect,it } from "vitest";
import { directoryPath,directoryPayload } from "./directoryUtils";
describe("directory form",()=>{
 it("normalizes root and trims names and paths",()=>{
  expect(directoryPath("/")).toBe("");
  expect(directoryPayload("  Downloads  ","local:downloads","/a/b/")).toEqual({name:"Downloads",path:"a/b",mount:"downloads",connection_id:null});
  expect(directoryPayload("Remote","remote:sftp","")).toEqual({name:"Remote",path:"",mount:null,connection_id:"sftp"});
 });
 it("rejects traversal, backslashes, blank names and missing sources",()=>{
  for(const path of ["../x","a/./b","a/../b","a"+String.fromCharCode(92)+"b"])expect(()=>directoryPath(path)).toThrow();
  expect(()=>directoryPayload("  ","local:media","")).toThrow();
  expect(()=>directoryPayload("name","","")).toThrow();
 });
});
