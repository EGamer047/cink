import {describe,expect,it} from "vitest";
import {bindingConflict,defaultShortcuts,keyStroke} from "./shortcuts";

function stroke(key:string,mods:Partial<KeyboardEvent>={}) {
 return keyStroke({key,ctrlKey:false,altKey:false,shiftKey:false,metaKey:false,...mods});
}
describe("keyboard shortcuts",()=>{
 it("normalizes modifiers and punctuation",()=>{
  expect(stroke("K",{ctrlKey:true,shiftKey:true})).toBe("Ctrl+Shift+K");
  expect(stroke("?",{shiftKey:true})).toBe("?");
  expect(stroke("\\",{ctrlKey:true})).toBe("Ctrl+Backslash");
  expect(stroke("+",{shiftKey:true})).toBe("Shift+Plus");
  expect(stroke("Control",{ctrlKey:true})).toBe("");
 });
 it("rejects identical and prefix bindings",()=>{
  expect(bindingConflict(defaultShortcuts)).toBe("");
  expect(bindingConflict({...defaultShortcuts,search:"g d"})).toContain("conflicts");
  expect(bindingConflict({...defaultShortcuts,search:"g"})).toContain("conflicts");
  expect(bindingConflict({...defaultShortcuts,search:""})).toBe("");
 });
});
