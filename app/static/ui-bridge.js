// Keep navigation between individually migrated and legacy pages consistent.
(() => {
  fetch("/ui-config.json", {cache:"no-store"}).then(r=>r.json()).then(config=>{
    const enabled=new Set(config.pages||[]);
    const navigate=()=>{
      if(new URLSearchParams(location.search).get("ui")==="legacy")return;
      const page=location.hash.slice(1).split("/")[0];
      if(enabled.has(page)) location.assign("/ui/"+page);
    };
    window.addEventListener("hashchange",navigate);
    window.addEventListener("popstate",navigate);
    if(new URLSearchParams(location.search).get("ui")!=="legacy")navigate();
  }).catch(()=>{});
})();
