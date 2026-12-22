import {describe,expect,it} from "vitest";
import {passwordStrength} from "./passwordStrength";

describe("password strength",()=>{
 it("scores length and character variety without exposing the password",()=>{
  expect(passwordStrength("")).toBe(0);
  expect(passwordStrength("short")).toBe(0);
  expect(passwordStrength("longpassword")).toBe(2);
  expect(passwordStrength("LongPassword123!")).toBe(4);
 });
});
