import { afterEach, describe, expect, it, vi } from "vitest";
import { listenPageAction,requestPageAction } from "./pageActions";
afterEach(()=>vi.unstubAllGlobals());
describe("page actions",()=>{
 it("delivers an action requested before a lazy page mounts once",()=>{
  const target=new EventTarget();
  vi.stubGlobal("window",Object.assign(target,{location:{pathname:"/ui/sources"}}));
  const handler=vi.fn();
  requestPageAction("cink-add-source");
  const stop=listenPageAction("cink-add-source",handler);
  expect(handler).toHaveBeenCalledTimes(1);
  requestPageAction("cink-add-source");
  expect(handler).toHaveBeenCalledTimes(2);stop();
 });
 it("does not replay a request on another route",()=>{
  const target=new EventTarget(),location={pathname:"/ui/directories"};
  vi.stubGlobal("window",Object.assign(target,{location}));
  requestPageAction("cink-add-directory");location.pathname="/ui/sources";
  const handler=vi.fn(),stop=listenPageAction("cink-add-directory",handler);
  expect(handler).not.toHaveBeenCalled();stop();
 });
});
