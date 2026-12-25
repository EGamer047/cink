import {afterEach, describe, expect, it} from "vitest";
import {noticeStorageKey, noticeUser, setNoticeUser} from "./noticeStorage";

describe("account notification storage", () => {
 afterEach(()=>setNoticeUser(null));
 it("keeps history, read state and run tracking in separate account namespaces",()=>{
  for(const kind of ["history","observed","delivered"] as const){
   expect(noticeStorageKey(kind,1)).not.toBe(noticeStorageKey(kind,2));
   expect(noticeStorageKey(kind,null)).toBeNull();
   expect(noticeStorageKey(kind,0)).toBeNull();
  }
  expect(noticeStorageKey("history",1)).not.toBe(noticeStorageKey("delivered",1));
 });
 it("clears the active identity on sign-out and rejects invalid IDs",()=>{
  setNoticeUser(1); expect(noticeUser()).toBe(1);
  setNoticeUser(null); expect(noticeUser()).toBeNull();
  setNoticeUser(NaN); expect(noticeUser()).toBeNull();
 });
});
