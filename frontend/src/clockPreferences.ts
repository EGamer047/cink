export type ClockPreferences = {timezone:string;clock_hours:string;clock_date:string};
const key="cink-clock-preferences";
export function readClockPreferences():ClockPreferences|null {
 try {
  const value=JSON.parse(localStorage.getItem(key)||"null");
  return value&&typeof value.timezone==="string"&&typeof value.clock_hours==="string"&&typeof value.clock_date==="string"?value:null;
 } catch {return null}
}
export function saveClockPreferences(value:ClockPreferences) {
 try {localStorage.setItem(key,JSON.stringify({timezone:value.timezone,clock_hours:value.clock_hours,clock_date:value.clock_date}))} catch {}
}
