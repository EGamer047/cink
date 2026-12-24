import {describe,expect,it,vi} from "vitest";
import {releasePresentation,withPresentationTimeout} from "./presentation";

describe("release and tour presentation",()=>{
 it("holds automatic tours until the unread release is dismissed",()=>{
  let gate=releasePresentation("checking",{type:"checked",unread:true});
  expect(gate).toBe("waiting");
  gate=releasePresentation(gate,{type:"opened"});expect(gate).toBe("showing");
  gate=releasePresentation(gate,{type:"closed"});expect(gate).toBe("ready");
 });
 it("allows tours after a check with no unread release",()=>{
  expect(releasePresentation("checking",{type:"checked",unread:false})).toBe("ready");
 });
 it("does not wait forever for a stalled release check",async()=>{
  vi.useFakeTimers();
  try{
   const result=withPresentationTimeout(new Promise(()=>{}),100);
   const rejected=expect(result).rejects.toThrow("timed out");
   await vi.advanceTimersByTimeAsync(100);await rejected;
  }finally{vi.useRealTimers()}
 });
});
