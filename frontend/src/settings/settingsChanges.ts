const SETTINGS_PATCH_EVENT="cink-settings-patch";
export type SettingsPatch={critical_verification?:boolean;timezone?:string;clock_hours?:string;clock_date?:string;idle_minutes?:number;dashboard_show_manual?:boolean};
export type VersionedSettingsPatches=Map<keyof SettingsPatch,{version:number;value:unknown}>;

export function mergeSettingsPatches<T extends Record<string,unknown>>(data:T, patches:VersionedSettingsPatches, since:number):T{
 const latest:Record<string,unknown>={...data};
 for(const [key,patch] of patches)if(patch.version>since)latest[key]=patch.value;
 return latest as T;
}

export function publishSettingsPatch(target:EventTarget, patch:SettingsPatch){
 target.dispatchEvent(new CustomEvent<SettingsPatch>(SETTINGS_PATCH_EVENT,{detail:patch}));
}

export function subscribeSettingsPatch(target:EventTarget, update:(patch:SettingsPatch)=>void){
 const listener=(event:Event)=>update((event as CustomEvent<SettingsPatch>).detail);
 target.addEventListener(SETTINGS_PATCH_EVENT,listener);
 return ()=>target.removeEventListener(SETTINGS_PATCH_EVENT,listener);
}
