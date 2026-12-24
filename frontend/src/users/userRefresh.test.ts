import {describe, expect, it, vi} from "vitest";
import {canDeleteUser, watchUserRefresh} from "./userRefresh";

describe("user management refresh",()=>{
 it("refreshes on focus and when visible, and removes listeners on cleanup",()=>{
  const windowTarget=new EventTarget();
  const documentTarget=Object.assign(new EventTarget(),{visibilityState:"hidden"});
  const refresh=vi.fn();
  const stop=watchUserRefresh(windowTarget,documentTarget,refresh);
  documentTarget.dispatchEvent(new Event("visibilitychange"));
  expect(refresh).not.toHaveBeenCalled();
  documentTarget.visibilityState="visible";
  documentTarget.dispatchEvent(new Event("visibilitychange"));
  windowTarget.dispatchEvent(new Event("focus"));
  expect(refresh).toHaveBeenCalledTimes(2);
  stop();windowTarget.dispatchEvent(new Event("focus"));
  documentTarget.dispatchEvent(new Event("visibilitychange"));
  expect(refresh).toHaveBeenCalledTimes(2);
 });
 it("protects the original administrator and current account from deletion",()=>{
  expect(canDeleteUser({id:1,username:"original"},"other")).toBe(false);
  expect(canDeleteUser({id:2,username:"current"},"current")).toBe(false);
  expect(canDeleteUser({id:3,username:"other"},"current")).toBe(true);
 });
});
