import {describe,expect,it} from "vitest";
import {bindingConflict,defaultShortcuts,keyStroke,heldCombinations} from "./shortcuts";

function stroke(key:string,mods:Partial<KeyboardEvent>={}) {
 return keyStroke({key,ctrlKey:false,altKey:false,shiftKey:false,metaKey:false,...mods});
}
describe("keyboard shortcuts",()=>{
 it("retains a held prefix across successive keys and clears it on release",()=>{
  const held=heldCombinations();
  const event=(key:string)=>({key,code:"Key"+key.toUpperCase(),ctrlKey:false,altKey:false,shiftKey:false,metaKey:false,repeat:false}) as KeyboardEvent;
  expect(held.down(event("a"))).toBe("a");
  expect(held.down(event("d"))).toBe("A+D");
  held.up(event("d"));
  expect(held.down(event("s"))).toBe("A+S");
  held.up(event("s"));held.up(event("a"));
  expect(held.down(event("d"))).toBe("d");
 });
 it("normalizes modifiers and punctuation",()=>{
  expect(stroke("K",{ctrlKey:true,shiftKey:true})).toBe("Ctrl+Shift+K");
  expect(stroke("?",{shiftKey:true})).toBe("?");
  expect(stroke("#",{shiftKey:true,code:"Digit3"})).toBe("Shift+3");
  expect(stroke("£",{ctrlKey:true,shiftKey:true,code:"Digit3"})).toBe("Ctrl+Shift+3");
  expect(stroke("#",{ctrlKey:true,shiftKey:true,code:"Digit3"})).toBe("Ctrl+Shift+3");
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
