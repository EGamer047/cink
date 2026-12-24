import { createContext, useContext } from "react";

// Standalone settings tabs remain active. Collapsible sections provide their
// current visibility while retaining their mounted form state.
export const SettingsSectionActivity = createContext(true);
export const useSettingsSectionActivity = () => useContext(SettingsSectionActivity);

export function startSettingsPolling(load: () => void, isVisible = () => !document.hidden) {
  if (isVisible()) load();
  const timer = setInterval(() => { if (isVisible()) load(); }, 5000);
  return () => clearInterval(timer);
}
