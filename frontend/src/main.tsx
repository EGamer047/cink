import { installFormValidation } from "./formValidation";
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { ChakraProvider, Box, Button, Text } from "@chakra-ui/react";
import { Provider, useDispatch } from "react-redux";
import { createRoot } from "react-dom/client";
import { system, applyThemePreferences, type ThemePreference } from "./theme";
import { store, setTheme as setStoredTheme } from "./store";
import { pages, type Page } from "./routes";
import { WorkspaceShell, Dashboard, SyncPage } from "./workspace";
const DirectoriesPage=lazy(()=>import("./files").then(m=>({default:m.DirectoriesPage})));
const SourcesPage=lazy(()=>import("./files").then(m=>({default:m.SourcesPage})));
const FilesPage=lazy(()=>import("./files").then(m=>({default:m.FilesPage})));
const SettingsPage=lazy(()=>import("./settings").then(m=>({default:m.SettingsPage})));
const UsersPage=lazy(()=>import("./users").then(m=>({default:m.UsersPage})));
import { AuthGate } from "./auth";
import "./style.css";

// A deployment can replace a lazy chunk while an older tab is still open.
// Keep failures visible and let the user reload the current route safely.
class WorkspaceErrorBoundary extends Component<{children:ReactNode},{error:Error|null}> {
  state:{error:Error|null}={error:null};
  static getDerivedStateFromError(error:Error){return {error};}
  componentDidCatch(error:Error){console.error("Workspace rendering failed",error);}
  render(){
    if(!this.state.error)return this.props.children;
    return <Box p="6"><Text role="alert">This page could not be loaded. Reload to try again.</Text>
      <Button className="primary" mt="3" onClick={()=>location.reload()}>Reload page</Button>
      <Button variant="outline" mt="3" ml="2" asChild><a href={"/?ui=legacy#"+(location.pathname.split("/")[2]||"dashboard")}>Open legacy page</a></Button>
    </Box>;
  }
}
const views: Record<string, React.ComponentType> = {
  dashboard: Dashboard, sync: SyncPage, directories: DirectoriesPage, sources: SourcesPage, files: FilesPage, settings: SettingsPage, users: UsersPage
};
installFormValidation();
function App() {
  const [enabled, setEnabled] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const [pathname,setPathname]=useState(()=>location.pathname);
  const dispatch = useDispatch();
  useEffect(()=>{
    const update=()=>setPathname(location.pathname);
    window.addEventListener("popstate",update);
    window.addEventListener("cink-workspace-navigate",update);
    return()=>{window.removeEventListener("popstate",update);window.removeEventListener("cink-workspace-navigate",update)};
  },[]);

  useEffect(() => {
    const syncTheme = () => {
      let value: string | null = null;
      try { value = localStorage.getItem("theme"); } catch { /* Storage may be unavailable. */ }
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
  const page = pathname.split("/")[2] as Page;
  const View = views[page];
  if (error) return <Box p="6"><Text role="alert">{error}</Text><Button variant="outline" asChild><a href={"/?ui=legacy#"+(page || "dashboard")}>Open legacy page</a></Button></Box>;
  if (enabled === null) return <Box p="6">Loading workspace…</Box>;
  if (!pages.includes(page) || !enabled.includes(page) || !View) {
    location.replace("/?ui=legacy#" + (pages.includes(page) ? page : "dashboard"));
    return null;
  }
  return <AuthGate><WorkspaceShell enabledPages={enabled}>
    <Suspense fallback={<Box p="4">Loading page…</Box>}><View /></Suspense>
  </WorkspaceShell></AuthGate>;
}
createRoot(document.getElementById("root")!).render(<Provider store={store}><ChakraProvider value={system}><WorkspaceErrorBoundary><App /></WorkspaceErrorBoundary></ChakraProvider></Provider>);


