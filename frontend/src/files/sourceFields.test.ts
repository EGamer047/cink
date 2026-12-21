import { describe,expect,it } from "vitest";
import { defaultPort, sourcePath } from "./sourceFields";
describe("source form fields",()=>{
 it("uses protocol defaults and the Seedr SFTP port",()=>{
  expect(defaultPort("sftp"," SFTP.SEEDR.CC ")).toBe(2222);
  expect(defaultPort("sftp","example.test")).toBe(22);
  expect(defaultPort("webdav","example.test")).toBe(443);
  expect(defaultPort("ftps","example.test")).toBe(21);
 });
 it("joins and validates SMB shares",()=>{
  expect(sourcePath("smb"," Media ","/Projects/")).toBe("/Media/Projects");
  expect(()=>sourcePath("smb","bad/share","/")).toThrow();
  expect(sourcePath("sftp","","/folder")).toBe("/folder");
 });
});
