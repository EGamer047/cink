import { describe, expect, it } from "vitest";
import { join, writable, bytes, fileType, duration } from "./fileManagerUtils";
describe("file manager helpers",()=>{
 it("respects source permissions and availability",()=>{
  const sources=[{kind:"local",id:"Media",available:true,writable:false},{kind:"remote",id:"sftp",available:true},{kind:"local",id:"offline",available:false}];
  expect(writable({kind:"local",id:"Media",path:""},sources)).toBe(false);
  expect(writable({kind:"remote",id:"sftp",path:""},sources)).toBe(true);
  expect(writable({kind:"local",id:"offline",path:""},sources)).toBe(false);
  expect(writable(null,sources)).toBe(false);
 });
 it("classifies files case-insensitively and prioritizes folders",()=>{
  expect(fileType({name:"MOVIE.MP4",is_directory:false})).toBe("video");
  expect(fileType({name:"folder.txt",is_directory:true})).toBe("folder");
  expect(fileType({name:"unknown",is_directory:false})).toBe("file");
 });
 it("formats paths and metrics",()=>{
  expect(join("","folder")).toBe("folder");
  expect(join("folder","file")).toBe("folder/file");
  expect(bytes(null)).toBe("—");
  expect(duration(3661)).toBe("01:01:01");
  expect(duration(null)).toBe("—");
  expect(bytes(1024)).toBe("1.0 KiB");
  expect(bytes(1024**2)).toBe("1.0 MiB");
  expect(bytes(1024**3)).toBe("1.0 GiB");
 });
});

import { normalizeSources } from "./fileManagerUtils";
describe("file manager source response",()=>{
 it("normalizes production and actual grouped demo sources",()=>{
  expect(normalizeSources([{id:"media",kind:"local",protocol:"local",name:"media",available:true}])).toEqual([{id:"media",kind:"local",protocol:"local",name:"media",available:true,path:""}]);
  expect(normalizeSources({local:[{id:"media",available:true}],remote:[{id:"server",protocol:"sftp"}]})).toEqual([
   {id:"media",kind:"local",protocol:"local",name:"media",available:true,path:""},
   {id:"server",kind:"remote",protocol:"sftp",name:"server",available:true,path:""}
  ]);
  expect(normalizeSources({detail:"error"})).toEqual([]);
  expect(normalizeSources([null,{},42])).toEqual([]);
 });
});

import { transferPayload, uploadParameters } from "./fileManagerUtils";
describe("file manager request contracts",()=>{
 it("sends complete source and destination locations for folder and file transfers",()=>{
  const sources=[{kind:"local" as const,id:"media",path:"Projects/Folder"},{kind:"local" as const,id:"media",path:"Projects/file.txt"}];
  const destination={kind:"remote" as const,id:"server",path:"archive"};
  expect(transferPayload("move",sources,destination)).toEqual({action:"move",sources,destination});
 });
 it("encodes the upload location, filename and cancellation identifier",()=>{
  const params=uploadParameters({kind:"local",id:"media",path:"A & B"},"file name.txt","abc123");
  expect(Object.fromEntries(params)).toEqual({kind:"local",id:"media",path:"A & B",name:"file name.txt",upload_id:"abc123"});
 });
});

import { normalizeTransfer } from "./fileManagerUtils";
describe("transfer status",()=>{
 it("renders completed demo and successful production transfers consistently",()=>{
  expect(normalizeTransfer({id:"demo",status:"completed",files:1,files_done:1}).status).toBe("success");
  const actual=normalizeTransfer({id:"real",status:"success",source_names:["Projects"],speed_samples:[1,2],finished:123});
  expect(actual).toMatchObject({status:"success",source_names:["Projects"],speed_samples:[1,2],finished:123});
  expect(normalizeTransfer({status:"error",error:"failed"}).status).toBe("error");
 });
});
