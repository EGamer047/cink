import { lazy, Suspense, useEffect, useState } from "react";
import { ChakraProvider, Box, Button, Text } from "@chakra-ui/react";
import { Provider, useDispatch, useSelector } from "react-redux";
import { createRoot } from "react-dom/client";
import { system, applyThemePreferences, setThemePreference, type ThemePreference } from "./theme";
import { store, setTheme as setStoredTheme, type RootState } from "./store";
import { useGetStatusQuery } from "./api";
import { pages, type Page } from "./routes";
import { WorkspaceShell, Dashboard, SyncPage } from "./workspace";
const DirectoriesPage=lazy(()=>import("./files").then(m=>({default:m.DirectoriesPage})));
const SourcesPage=lazy(()=>import("./files").then(m=>({default:m.SourcesPage})));
const FilesPage=lazy(()=>import("./files").then(m=>({default:m.FilesPage})));
const SettingsPage=lazy(()=>import("./settings").then(m=>({default:m.SettingsPage})));
import { AuthGate } from "./auth";
import "./style.css";

const views: Record<string, React.ComponentType> = {
  dashboard: Dashboard, sync: SyncPage, directories: DirectoriesPage, sources: SourcesPage, files: FilesPage, settings: SettingsPage
};
function ConnectionStatus() {
  const { isLoading, isError } = useGetStatusQuery(undefined, { pollingInterval: 30000 });
  return <Text fontSize="xs" color="fg.muted" role="status">{isLoading ? "Connecting…" : isError ? "Connection unavailable" : "Connected"}</Text>;
}
function App() {
  const [enabled, setEnabled] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const dispatch = useDispatch();
  const theme = useSelector((state: RootState) => state.ui.theme);
  useEffect(() => {
    const syncTheme = () => {
      const value = localStorage.getItem("theme");
      const selected: ThemePreference = value === "light" || value === "windows95" ? value : "dark";
      dispatch(setStoredTheme(selected));
      applyThemePreferences(selected);
    };
    syncTheme();
    window.addEventListener("cink-theme-change", syncTheme);
    window.addEventListener("storage", syncTheme);
    return () => { window.removeEventListener("cink-theme-change", syncTheme); window.removeEventListener("storage", syncTheme); };
  }, [dispatch]);
  useEffect(() => {
    fetch("/ui-config.json", {credentials:"same-origin"}).then(r => {
      if (!r.ok) throw Error("Unable to load UI configuration");
      return r.json();
    }).then(data => setEnabled(Array.isArray(data.pages) ? data.pages : []))
      .catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if(!enabled||!location.hash)return;
    const [target,section]=location.hash.slice(1).split("/");
    if(!pages.includes(target as Page))return;
    const current=location.pathname.split("/")[2];
    if(target===current) {
      history.replaceState(null,"",location.pathname+(section?"#"+section:""));
      return;
    }
    location.replace(enabled.includes(target)?"/ui/"+target+(section?"#"+section:""):"/?ui=legacy#"+location.hash.slice(1));
  },[enabled]);
  const page = location.pathname.split("/")[2] as Page;
  const View = views[page];
  if (error) return <Box p="6"><Text role="alert">{error}</Text><Button asChild><a href={"/?ui=legacy#"+(page || "dashboard")}>Open legacy page</a></Button></Box>;
  if (enabled === null) return <Box p="6">Loading workspace…</Box>;
  if (!pages.includes(page) || !enabled.includes(page) || !View) {
    location.replace("/?ui=legacy#" + (pages.includes(page) ? page : "dashboard"));
    return null;
  }
  return <AuthGate><WorkspaceShell enabledPages={enabled}>
    <Box display="flex" justifyContent="space-between" alignItems="center" mb="4"><ConnectionStatus /><Box display="flex" gap="2"><Button size="sm" variant="outline" onClick={()=>setThemePreference(theme==="dark"?"light":"dark")}>{theme==="dark"?"Light theme":"Dark theme"}</Button><Button size="sm" variant="outline" onClick={()=>window.dispatchEvent(new Event("cink-signout"))}>Sign out</Button></Box></Box>
    <Suspense fallback={<Box p="4">Loading page…</Box>}><View /></Suspense>
  </WorkspaceShell></AuthGate>;
}
createRoot(document.getElementById("root")!).render(<Provider store={store}><ChakraProvider value={system}><App /></ChakraProvider></Provider>);





