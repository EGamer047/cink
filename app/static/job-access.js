/* Shared access editor for jobs, directories and sync sources. */
(() => {
  const shield = "M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z";
  const roles = {general:"General user",network:"Network user",admin:"Admin user"};
  const routes = {job:"jobs",directory:"directories",source:"connections",mount:"mounts"};
  function el(tag, text, parent, cls) {
    const n = document.createElement(tag);
    if (text) n.textContent = text;
    if (cls) n.className = cls;
    if (parent) parent.append(n);
    return n;
  }
  function icon(parent, d) {
    const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 24 24"); svg.setAttribute("fill","none");
    svg.setAttribute("stroke","currentColor"); svg.setAttribute("stroke-width","1.8");
    svg.setAttribute("stroke-linecap","round"); svg.setAttribute("stroke-linejoin","round");
    svg.setAttribute("aria-hidden","true");
    const p = document.createElementNS(ns,"path"); p.setAttribute("d",d); svg.append(p); parent.append(svg);
  }
  async function request(kind,id,method="GET",data) {
    const r = await fetch("/api/"+routes[kind]+"/"+encodeURIComponent(id)+"/access", {
      method,headers:{"Content-Type":"application/json","X-Cink-Request":"1"},
      ...(data?{body:JSON.stringify(data)}:{})
    });
    const body = await r.json();
    if (!r.ok) throw Error(typeof body.detail === "string"?body.detail:"Unable to save access controls.");
    return body;
  }
  function input(parent,type,checked,name) {
    const n = el("input","",parent); n.type=type; n.checked=checked; if(name)n.name=name; return n;
  }
  function infoCard(parent,text){
    const card=el("div","",parent,"access-info-card");
    icon(card,"M12 11v6m0-10v1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z");
    el("span",text,card);
  }
  function mode(parent,title,description,checked) {
    const card=el("label","",parent,"access-mode");
    const n=input(card,"radio",checked,"access-mode");
    const text=el("span","",card); el("strong",title,text); el("small",description,text); return n;
  }
  function badge(parent,role) {
    const b=el("span","",parent,"users-badge role-"+role); icon(b,shield); el("span",roles[role]||role,b);
  }
  function avatar(parent,account) {
    const a=el("span","",parent,"access-avatar");
    if(account.avatar?.png&&/^[A-Za-z0-9+/=]+$/.test(account.avatar.png)){
      const img=el("img","",a);img.src="data:image/png;base64,"+account.avatar.png;img.alt="";return;
    }
    const seed=account.avatar?.seed||account.username||"Owner";
    let h=2166136261;for(const c of seed){h^=c.charCodeAt(0);h=Math.imul(h,16777619)>>>0}
    let state=h||1,cells="";
    for(let y=0;y<5;y++)for(let x=0;x<3;x++){
      state^=state<<13;state^=state>>>17;state^=state<<5;
      if((state>>>0)%2)for(const col of x===2?[x]:[x,4-x])cells+=`<rect x="${14+col*20}" y="${14+y*20}" width="18" height="18" rx="3"/>`;
    }
    a.innerHTML=`<svg viewBox="0 0 128 128" aria-hidden="true"><rect width="128" height="128" rx="24" fill="hsl(${h%360} 35% 20%)"/><g fill="hsl(${h%360} 72% 70%)">${cells}</g></svg>`;
  }
  async function open(kind,id,trigger) {
    const dialog=el("dialog","",document.body,"job-access-dialog");
    dialog.setAttribute("aria-label","Access controls");
    const header=el("header","",dialog); el("h2","Access controls",header);
    const close=el("button","",header); close.type="button"; close.setAttribute("aria-label","Close access controls");
    icon(close,"M5 5l14 14M5 19 19 5"); close.onclick=()=>dialog.close();
    const content=el("div","Loading access controls…",dialog,"job-access-content");
    dialog.addEventListener("close",()=>{dialog.remove();if(trigger.isConnected)trigger.focus()},{once:true});
    dialog.addEventListener("keydown",e=>{
      if(e.key==="Escape"){e.preventDefault();e.stopPropagation();dialog.close()}
      if(e.key==="Tab"){
        const f=[...dialog.querySelectorAll("button,input,select,textarea,a[href]")].filter(n=>!n.disabled&&n.getClientRects().length&&(n.type!=="radio"||n.checked));
        if(e.shiftKey&&document.activeElement===f[0]){e.preventDefault();f.at(-1)?.focus()}
        else if(!e.shiftKey&&document.activeElement===f.at(-1)){e.preventDefault();f[0]?.focus()}
      }
    });
    dialog.showModal();
    try {
      const {policy,accounts,role,current_user_id}=await request(kind,id);
      content.replaceChildren();
      el("p","Choose who can access this "+({job:"sync job",directory:"directory",source:"sync source",mount:"mounted storage"}[kind])+".",content,"access-intro");
      if(kind==="directory")infoCard(content,"General users access directories through File Manager. These rules also restrict directory access there.");
      const modes=el("div","",content,"access-modes");
      const everyone=mode(modes,"Everyone",kind==="source"?"Available to all network and admin users for source management.":"Available to all signed-in users.",policy.everyone);
      const selected=mode(modes,"Selected roles or users","Only the roles and users you choose.",!policy.everyone);
      const limits=el("div","",content,"access-limits");
      infoCard(limits,"Your account is included individually to prevent accidental loss of access. Another authorized manager can remove your access.");
      const roleGroup=el("fieldset","",limits,"access-role-group"); el("legend","Roles",roleGroup);
      const roleInputs=new Map();
      for(const [value,label] of Object.entries(roles)){
        if(kind==="source"&&value==="general")continue;
        if(role==="network"&&value==="admin")continue;
        const card=el("label","",roleGroup,"access-choice");
        const n=input(card,"checkbox",policy.roles.includes(value)); roleInputs.set(value,n);
        badge(card,value); el("span",label,card,"access-sr-only");
      }
      if(role==="network")el("small","Administrators always retain access to network-managed rules.",roleGroup,"access-hint");
      const userGroup=el("fieldset","",limits,"access-user-group"); el("legend","Individual users",userGroup);
      const userInputs=new Map();
      for(const account of accounts){
        if(kind==="source"&&account.role==="general")continue;
        const card=el("label","",userGroup,"access-choice access-user");
        const n=input(card,"checkbox",account.id===current_user_id||policy.users.includes(account.id)); n.disabled=account.id===current_user_id; userInputs.set(account.id,n);
        if(account.id===current_user_id){
          n.hidden=true;
          const protection=el("span","",card,"access-protected");protection.title="Your access is protected";icon(protection,shield);
        }
        avatar(card,account);
        const info=el("span","",card,"access-user-info");
        el("strong",account.username+(account.id===current_user_id?" (You)":""),info); badge(info,account.role);
      }
      const update=()=>{limits.hidden=everyone.checked}; everyone.onchange=selected.onchange=update; update();
      const error=el("p","",content); error.setAttribute("role","alert");
      const footer=el("footer","",dialog);
      const cancel=el("button","Cancel",footer); cancel.type="button"; cancel.onclick=()=>dialog.close();
      const save=el("button","Save access",footer,"primary"); save.type="button";
      save.onclick=async()=>{
        save.disabled=true;error.textContent="";
        try{
          await request(kind,id,"PUT",{everyone:everyone.checked,
            roles:[...roleInputs].filter(([,n])=>n.checked).map(([v])=>v),
            users:[...userInputs].filter(([,n])=>n.checked).map(([v])=>v)});
          dialog.close();
        }catch(ex){error.textContent=ex.message;save.disabled=false}
      };
    } catch(ex){content.textContent=ex.message}
  }
  document.addEventListener("click",event=>{
    const button=event.target.closest("[data-job-access],[data-resource-access]");
    if(!button)return;
    const kind=button.dataset.resourceAccess||"job", id=button.dataset.resourceId||button.dataset.jobAccess;
    if(routes[kind]&&id)void open(kind,id,button);
  });
})();
