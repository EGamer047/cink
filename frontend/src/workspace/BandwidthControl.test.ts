import {describe,expect,it} from "vitest";
import {bandwidthError,preferredRateUnit} from "./BandwidthControl";
describe("bandwidth units",()=>{
 it("recognizes exact saved units and byte rates",()=>{
  expect(preferredRateUnit(1024)).toBe("MiB/s");
  expect(preferredRateUnit(1/1024)).toBe("B/s");
  expect(preferredRateUnit(1000000/1024)).toBe("MB/s");
  expect(bandwidthError({rate_kib:1/1024,scheduled_kib:null,periods:[]})).toBe("");
 });
});
