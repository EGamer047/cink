let shortcutNavigationActive=false;
export function finishShortcutNavigation() {
 if(!shortcutNavigationActive)return;
 shortcutNavigationActive=false;
 window.dispatchEvent(new CustomEvent("cink-shortcut-navigation-state",{detail:false}));
}

// Keep the workspace mounted during shortcut navigation so held keys survive route changes.
export function navigateWorkspace(href:string) {
 const url=new URL(href,location.origin);
 if(url.origin!==location.origin||!url.pathname.startsWith("/ui/")){
  location.assign(href);return;
 }
 shortcutNavigationActive=true;
 window.dispatchEvent(new CustomEvent("cink-shortcut-navigation-state",{detail:true}));
 history.pushState(null,"",url.pathname+url.search+url.hash);
 window.dispatchEvent(new Event("cink-workspace-navigate"));
 window.scrollTo(0,0);
}
