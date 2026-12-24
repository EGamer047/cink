import {describe, expect, it, vi} from "vitest";
import {mergeSettingsPatches, publishSettingsPatch, subscribeSettingsPatch, type VersionedSettingsPatches} from "./settingsChanges";

describe("settings changes",()=>{
 it("shares critical verification with every mounted section",()=>{
  const target=new EventTarget(),general=vi.fn(),backups=vi.fn();
  const stopGeneral=subscribeSettingsPatch(target,general),stopBackups=subscribeSettingsPatch(target,backups);
  publishSettingsPatch(target,{critical_verification:false});
  expect(general).toHaveBeenCalledWith({critical_verification:false});
  expect(backups).toHaveBeenCalledWith({critical_verification:false});
  stopGeneral();stopBackups();publishSettingsPatch(target,{critical_verification:true});
  expect(backups).toHaveBeenCalledTimes(1);
 });
 it("preserves changes made while a settings request was in flight",()=>{
  const patches:VersionedSettingsPatches=new Map([
   ["critical_verification",{version:3,value:false}],["timezone",{version:1,value:"UTC"}]
  ]);
  expect(mergeSettingsPatches({critical_verification:true,timezone:"Asia/Colombo"},patches,2))
   .toEqual({critical_verification:false,timezone:"Asia/Colombo"});
 });
});
