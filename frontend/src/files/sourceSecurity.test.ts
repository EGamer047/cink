import { beforeEach, describe, expect, it, vi } from "vitest";
const request=vi.hoisted(()=>vi.fn());
vi.mock("./sourceRequest",()=>({sourceRequest:request}));
import { prepareSource, testSavedSource } from "./sourceSecurity";

beforeEach(()=>{request.mockReset()});
describe("saved source SSH verification",()=>{
 it("inspects and approves the key before testing a saved SFTP connection",async()=>{
  request.mockResolvedValueOnce({approved:false,fingerprint:"SHA256:test",previous:null})
   .mockResolvedValueOnce({}).mockResolvedValueOnce({file_read:true});
  const approve=vi.fn().mockResolvedValue(true);
  await expect(testSavedSource("id",{protocol:"sftp",host:"EXAMPLE.test",port:22},approve)).resolves.toEqual({file_read:true});
  expect(request.mock.calls.map(c=>c[0])).toEqual(["ssh/inspect","ssh/approve","connections/id/test"]);
  expect(request.mock.calls[0][2]).toEqual({host:"example.test",port:22});
  expect(approve).toHaveBeenCalledOnce();
 });
 it("does not test when approval is declined",async()=>{
  request.mockResolvedValueOnce({approved:false,fingerprint:"SHA256:test",previous:"old"});
  await expect(testSavedSource("id",{protocol:"sftp",host:"example.test"},()=>false)).rejects.toThrow("cancelled");
  expect(request).toHaveBeenCalledTimes(1);
 });
 it("preserves saved hostname case in edited credentials",async()=>{
  request.mockResolvedValueOnce({approved:true});
  const source=await prepareSource({protocol:"sftp",host:"EXAMPLE.test",port:22});
  expect(source.host).toBe("EXAMPLE.test");
  expect(request.mock.calls[0][2]).toEqual({host:"example.test",port:22});
 });
 it("tests non-SSH sources without key inspection",async()=>{
  request.mockResolvedValueOnce({file_read:false});
  await testSavedSource("id",{protocol:"webdav",host:"example.test"},()=>false);
  expect(request.mock.calls.map(c=>c[0])).toEqual(["connections/id/test"]);
 });
});
