import { describe,expect,it } from "vitest";
import { validationMessage } from "./formValidation";
function control(validity:Partial<ValidityState>,extras:Record<string,unknown>={}){
 return {validity,...extras} as unknown as HTMLInputElement;
}
describe("legacy validation messages",()=>{
 it("explains required, length and range errors",()=>{
  expect(validationMessage(control({valueMissing:true}))).toBe("This field is required.");
  expect(validationMessage(control({tooShort:true},{minLength:12}))).toBe("Enter at least 12 characters.");
  expect(validationMessage(control({rangeOverflow:true},{min:"1",max:"65535"}))).toBe("Enter a value between 1 and 65535.");
 });
 it("explains pattern and email errors",()=>{
  expect(validationMessage(control({patternMismatch:true}))).toBe("Enter a value in the requested format.");
  expect(validationMessage(control({typeMismatch:true},{type:"email"}))).toBe("Enter a valid email address.");
 });
});
