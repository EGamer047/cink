import { beforeEach,describe,expect,it,vi } from "vitest";
const request=vi.hoisted(()=>vi.fn());
vi.mock("./sourceRequest",()=>({sourceRequest:request}));
import { removeSavedSource } from "./sourceActions";
beforeEach(()=>{request.mockReset()});
describe("source removal",()=>{
 it("closes confirmation before starting the request, including conflicts",async()=>{
  const close=vi.fn();
  request.mockRejectedValue("Source is used by a directory.");
  const failure=await removeSavedSource("source-id",close).catch(e=>e);
  expect(failure).toBe("Source is used by a directory.");
  expect(close).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith("connections/source-id","DELETE");
 });
});
