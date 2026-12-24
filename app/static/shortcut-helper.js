/* Contextual shortcut hints. The hint never takes focus or handles actions. */
(() => {
  const modifierNames={Control:"Ctrl",Alt:"Alt",Shift:"Shift",Meta:"Meta"};
  const formLabels={cancel:"Cancel",next:"Next",advanced:"Advanced",save:"Save",back:"Back",apply:"Apply"};
  let actions=[],timer,shown="",prefix="",plain="",lastTarget=null,lastMods="";
  const hint=document.createElement("div");
  hint.className="cink-shortcut-helper";
  hint.setAttribute("aria-hidden","true");
  hint.setAttribute("popover","manual");
  hint.hidden=true;
  document.body.append(hint);
  function hide(){
    clearTimeout(timer);timer=undefined;shown="";
    if(typeof hint.hidePopover==="function"&&hint.matches(":popover-open"))hint.hidePopover();
    hint.hidden=true;
  }
  function canonical(value){
    const steps=(value||"").split(" ").filter(Boolean);
    return steps.length>1&&steps.every(k=>k.length===1)
      ? steps.map(k=>k.toUpperCase()).join("+") : steps.join("+");
  }
  function available(target){
    const dialog=[...document.querySelectorAll("dialog[open]")].at(-1);
    if(dialog?.querySelector(".shortcut-dialog,.legacy-shortcut-body"))return [];
    if(dialog||target?.closest("form")){
      const root=dialog||target.closest("form");
      return [...root.querySelectorAll("[data-cink-form-key]")].filter(b=>!b.disabled&&b.getClientRects().length)
        .map(b=>({label:formLabels[b.dataset.cinkFormKey?.replace(/^Alt\+Shift\+/,"").toLowerCase()]||
          (b.getAttribute("aria-label")||b.textContent||"").trim(),binding:b.dataset.cinkFormKey}));
    }
    return actions.filter(a=>{
      if(!a.context)return true;
      if(a.id.startsWith("job_"))return !!document.activeElement?.closest("[data-job-shortcut-id]");
      if(a.id==="file_select_all")return !!document.querySelector('.fm-row .fm-select:not(:disabled)');
      if(a.id==="file_clear")return !!document.querySelector('.fm-select:checked');
      if(a.id==="file_rename"||a.id==="file_info"){
        const count=document.querySelectorAll('.fm-select:checked').length;
        return count===1&&(a.id==="file_info"||!document.querySelector('[data-shortcut="file-cut"]:disabled'));
      }
      const targetName=a.id.replaceAll("_","-");
      const control=[...document.querySelectorAll("[data-shortcut]")].find(el=>el.dataset.shortcut===targetName);
      return !!control&&!control.disabled&&!!control.getClientRects().length;
    });
  }
  function update(target,mods,refresh=false){
    const list=available(target);
    const typing=!!target?.closest("input,textarea,select,[contenteditable=true]");
    const p=mods||(!typing?plain:"");
    if(!p){prefix="";hide();return}
    const matches=list.map(a=>({...a,value:canonical(a.binding)}))
      .filter(a=>a.value.startsWith(p+"+"))
      .map(a=>({...a,key:a.value.slice(p.length+1)}))
      .filter(a=>a.key);
    if(!matches.length){prefix="";hide();return}
    if(!refresh&&prefix===p&&(shown===p||timer))return;
    hide();prefix=p;
    timer=setTimeout(()=>{
      timer=undefined;
      if(prefix!==p)return;
      hint.replaceChildren();
      const lead=document.createElement("strong");
      lead.className="cink-shortcut-helper-prefix";
      lead.textContent="⌨  "+p.split("+").join(" + ")+" +";
      hint.append(lead);
      const choices=document.createElement("span");
      choices.className="cink-shortcut-helper-choices";
      choices.style.setProperty("--helper-columns",String(Math.min(3,matches.length)));
      matches.forEach((a,i)=>{
        const item=document.createElement("span");item.className="cink-shortcut-helper-choice";
        const keys=document.createElement("span");keys.className="cink-shortcut-helper-keys";
        a.key.split("+").forEach((part,j)=>{
          if(j){const plus=document.createElement("small");plus.textContent="+";keys.append(plus)}
          const key=document.createElement("kbd");key.textContent=part;keys.append(key);
        });
        const label=document.createElement("span");label.textContent=a.label+(i<matches.length-1?",":"");
        item.append(keys,label);choices.append(item);
      });
      hint.append(choices);hint.hidden=false;shown=p;
      if(typeof hint.showPopover==="function"){try{hint.showPopover()}catch{}}else document.querySelector("dialog[open]")?.append(hint);
    },refresh?0:600);
  }
  function modifiers(e){
    return [e.ctrlKey&&"Ctrl",e.altKey&&"Alt",e.shiftKey&&"Shift",e.metaKey&&"Meta"].filter(Boolean).join("+");
  }
  window.addEventListener("cink-shortcut-helper-bindings",e=>{
    actions=e.detail||[];prefix="";hide();
    if(actions.length&&(plain||lastMods))update(document.activeElement,lastMods,true);
  });
  document.addEventListener("keydown",e=>{
    if(matchMedia("(max-width: 600px)").matches||e.repeat||e.isComposing||e.getModifierState("AltGraph"))return;
    lastTarget=e.target;lastMods=modifiers(e);
    if(modifierNames[e.key]){update(lastTarget,modifiers(e));return}
    if(modifiers(e)){prefix="";hide();return}
    const key=e.key.length===1?e.key.toUpperCase():"";
    if(!plain&&key&&!e.target.closest("input,textarea,select,[contenteditable=true]")){
      plain=key;update(lastTarget,"");
    }else {prefix="";hide()}
  },true);
  document.addEventListener("keyup",e=>{
    lastMods=modifiers(e);
    if(!modifierNames[e.key]&&plain===(e.key.length===1?e.key.toUpperCase():""))plain="";
    prefix="";hide();
    if(lastMods||plain)update(document.activeElement,lastMods);
  },true);
  window.addEventListener("blur",()=>{plain="";lastMods="";prefix="";hide()});
  document.addEventListener("visibilitychange",()=>{if(document.hidden){plain="";lastMods="";prefix="";hide()}});
})();
