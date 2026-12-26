import {useCallback, useEffect, useRef, useState} from "react";
import type {Driver, DriveStep, PopoverDOM} from "driver.js";
import "driver.js/dist/driver.css";
import "./onboarding.css";
import {tours} from "./tours";
import {setTourSample} from "./tourSample";
import {apiRequest, ApiError} from "../api";
import {notify} from "../notifications";
import {takeProgress, type Progress} from "./progress";

// DOM rectangles are viewport pixels. Fixed-position CSS values inside a
// zoomed document are expressed in unscaled CSS pixels.
function documentScale(){
 const scale=Number.parseFloat(getComputedStyle(document.documentElement).zoom);
 return Number.isFinite(scale)&&scale>0?scale:1;
}
function visible(selector:string){
 if(!selector)return undefined;
 return Array.from(document.querySelectorAll<HTMLElement>(selector)).find(el=>el.getClientRects().length>0&&getComputedStyle(el).visibility!=="hidden");
}
function ready(page:string){
 // The header mounts before lazy page content. Collect steps only once the page exists.
 const content:Record<string,string>={directories:'[data-tour="directory-list"]',sources:'[data-tour="source-list"]',sync:'[data-tour="sync-jobs"]',files:'[data-tour="files-list"]',settings:'[data-tour="settings-nav"]',users:'[data-tour="users-list"][data-tour-ready="true"]'};
 return !!visible(tours[page][0].target)&&(!content[page]||!!visible(content[page]));
}
let runtime:Promise<[typeof import("driver.js"),typeof import("./actualPreviews")]>|undefined;
function loadTourRuntime(){
 return runtime??=Promise.all([import("driver.js"),import("./actualPreviews")]).catch(error=>{runtime=undefined;throw error});
}
function waitForPage(page:string):Promise<void>{
 if(ready(page))return Promise.resolve();
 return new Promise(resolve=>{
  const finish=()=>{observer.disconnect();clearTimeout(timeout);resolve()};
  const observer=new MutationObserver(()=>{if(ready(page))finish()});
  const timeout=setTimeout(finish,1000);
  observer.observe(document.getElementById("root")||document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["class","hidden"]});
 });
}
function icon(direction:"back"|"next"|"done"){
 const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
 svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");
 const path=document.createElementNS(svg.namespaceURI,"path");
 path.setAttribute("d",direction==="back"?"m15 18-6-6 6-6":direction==="done"?"m5 12 4 4L19 6":"m9 18 6-6-6-6");
 svg.append(path);return svg;
}

export function Onboarding({page,username,role,automaticEnabled,menuItem=false,onMenuOpen,onMenuReturn}:{page:string;username?:string;role?:string;automaticEnabled:boolean;menuItem?:boolean;onMenuOpen?:()=>void;onMenuReturn?:()=>void}){
 const [progress,setProgress]=useState<Progress|null>(null);
 const [loadError,setLoadError]=useState(false);
 const progressRef=useRef<Progress|null>(null),writes=useRef(Promise.resolve());
 const progressRequest=useRef(0),dismissedPages=useRef(new Set<string>());
 const accept=useCallback((value:Progress)=>{progressRef.current=value;setProgress(value)},[]);
 const reload=useCallback(()=>{
  if(!username)return;
  const request=++progressRequest.current;
  void writes.current.then(()=>apiRequest<Progress>("onboarding")).then(value=>{
   if(request!==progressRequest.current)return;
   setLoadError(false);accept(value);
  }).catch(()=>{if(request===progressRequest.current)setLoadError(true)});
 },[username,accept]);
 const persist=useCallback((change:(p:Progress)=>Progress)=>{
  const current=progressRef.current;if(!current)return;
  const next=change(current);++progressRequest.current;accept(next);
  writes.current=writes.current.then(async()=>{
   try{await apiRequest<Progress>("onboarding","PUT",next)}
   catch(error){if(error instanceof ApiError&&error.status===409)reload();else console.error("Unable to save tutorial progress",error)}
  });
 },[accept,reload]);
 useEffect(()=>{
  ++progressRequest.current;dismissedPages.current.clear();progressRef.current=null;setProgress(null);
  let live=true;
  if(username)void takeProgress(username).then(value=>{if(live){setLoadError(false);accept(value)}}).catch(()=>{if(live)setLoadError(true)});
  const reset=()=>{dismissedPages.current.clear();reload()};
  window.addEventListener("focus",reload);window.addEventListener("cink-onboarding-reset",reset);
  return()=>{live=false;++progressRequest.current;window.removeEventListener("focus",reload);window.removeEventListener("cink-onboarding-reset",reset)};
 },[username,reload,accept]);
 const help=useRef<HTMLButtonElement>(null),active=useRef<Driver|null>(null),generation=useRef(0);
 const cleanupShade=useRef<()=>void>(()=>{});
 const releaseInteraction=useRef<()=>void>(()=>{});
 const releaseGroups=useRef<()=>void>(()=>{});
 const running=useRef(false);
 const allowed=!!role&&!!tours[page]&&!(role==="general"&&["directories","sources"].includes(page))&&!(role!=="admin"&&page==="users");
 // Load the tour code while the workspace is in use, before Help is clicked.
 useEffect(()=>{if(username&&allowed)void loadTourRuntime().catch(()=>{})},[username,allowed]);
 const start=useCallback(async()=>{
  if(!username||!allowed||running.current)return;
  running.current=true;
  const token=++generation.current;
  try{
   const [{driver},{createActualPreview}]=await loadTourRuntime();
   if(token!==generation.current)return;
   // Lazy pages and their data can mount after the workspace header.
   await waitForPage(page);
   if(token!==generation.current)return;
   const groups:(()=>void)[]=[];
   const groupElements=new Map<string,HTMLElement>();
   const previews=new Map<string,HTMLElement>();
   const disposals=new Map<string,()=>void>();
   releaseGroups.current=()=>{
    previews.forEach((p,k)=>{const dispose=disposals.get(k);if(dispose)dispose();else p.remove()});
    groups.splice(0).forEach(clean=>clean());releaseGroups.current=()=>{};
   };
   const steps:DriveStep[]=tours[page].filter(s=>!!s.preview||!!s.sample||!!visible(s.target)).map(s=>({
    element:()=>{
     setTourSample(s.sample||null);
     if(s.sample==="file-menu"||s.sample==="file-bulk"){
      visible("#file-manager .fm-table")?.scrollIntoView({block:"center",behavior:"instant"});
     }
     if(s.preview&&(!s.fallback||!visible(s.target))){
      let panel=previews.get(s.preview);
      if(!panel){
       const actual=createActualPreview(s.preview);panel=actual.element;disposals.set(s.preview,actual.dispose);
       previews.set(s.preview,panel);
      }
      panel.style.display="block";
      return panel;
     }
     if(!s.group)return visible(s.target)||document.body;
     const existing=groupElements.get(s.target);if(existing)return existing;
     const proxy=document.createElement("div");
     groupElements.set(s.target,proxy);
     proxy.setAttribute("aria-hidden","true");
     Object.assign(proxy.style,{position:"fixed",pointerEvents:"none",opacity:"0"});
     document.body.append(proxy);
     const update=()=>{
      const rects=Array.from(document.querySelectorAll<HTMLElement>(s.target))
       .filter(e=>e.getClientRects().length&&getComputedStyle(e).visibility!=="hidden").map(e=>e.getBoundingClientRect());
      if(!rects.length)return;
      const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top));
      const scale=documentScale();
      Object.assign(proxy.style,{left:left/scale+"px",top:top/scale+"px",width:(Math.max(...rects.map(r=>r.right))-left)/scale+"px",height:(Math.max(...rects.map(r=>r.bottom))-top)/scale+"px"});
     };
     update();window.addEventListener("resize",update);window.addEventListener("scroll",update,true);
     groups.push(()=>{window.removeEventListener("resize",update);window.removeEventListener("scroll",update,true);proxy.remove()});
     return proxy;
    },
    popover:{title:s.title,description:s.description}
   }));
   if(!steps.length){running.current=false;return}
   let outcome:"defer"|"section"|"all"="defer";
   let shade:HTMLDivElement[]=[];
   const clear=()=>{shade.forEach(el=>el.remove());shade=[]};
   const decorate=(popover:PopoverDOM,opts:Parameters<NonNullable<import("driver.js").Config["onPopoverRender"]>>[1])=>{
    // The workspace becomes inert before Driver mounts its popover. Move
    // keyboard focus into the popover once it has been attached to the page.
    queueMicrotask(()=>{if(popover.wrapper.isConnected&&!popover.wrapper.contains(document.activeElement))popover.closeButton.focus({preventScroll:true})});
    popover.wrapper.style.maxWidth=Math.max(0,document.documentElement.clientWidth/documentScale()-24)+"px";
    const last=opts.index===steps.length-1;
    popover.previousButton.replaceChildren(icon("back"));popover.previousButton.setAttribute("aria-label","Previous step");popover.previousButton.title="Previous step";
    popover.nextButton.replaceChildren(icon(last?"done":"next"));popover.nextButton.setAttribute("aria-label",last?"Finish tour":"Next step");popover.nextButton.title=last?"Finish tour":"Next step";
    popover.closeButton.setAttribute("aria-label","Close tutorial");
    popover.footer.querySelectorAll(".cink-tour-skip-group").forEach(e=>e.remove());
    const group=document.createElement("div");group.className="cink-tour-skip-group";
    const add=(label:string,all:boolean)=>{
     const b=document.createElement("button");b.type="button";b.className="cink-tour-skip";b.textContent=label;
     b.onclick=()=>{outcome=all?"all":"section";opts.driver.destroy()};
     group.append(b);
    };
    add("Skip section",false);add("Skip all",true);
    popover.footer.insertBefore(group,popover.footerButtons);
   };
   const updateShade=(element?:Element)=>{
    clear();if(!element)return;
    const layer=document.querySelector(".driver-layer")||document.body;
    const frame=document.createElement("div");frame.className="cink-tour-frame";frame.setAttribute("aria-hidden","true");layer.append(frame);
    shade=Array.from({length:4},()=>{const el=document.createElement("div");el.className="cink-tour-glass";el.setAttribute("aria-hidden","true");layer.append(el);return el});
    const update=()=>{
     if(!element.isConnected)return;
     const r=element.getBoundingClientRect(),scale=documentScale(),p=12*scale;
     const w=document.documentElement.clientWidth,h=document.documentElement.clientHeight;
     const l=Math.max(0,Math.min(w,r.left-p)),t=Math.max(0,Math.min(h,r.top-p)),right=Math.max(l,Math.min(w,r.right+p)),bottom=Math.max(t,Math.min(h,r.bottom+p));
     Object.assign(frame.style,{left:l/scale+"px",top:t/scale+"px",width:(right-l)/scale+"px",height:(bottom-t)/scale+"px"});
     const rects=[[0,0,w,t],[0,t,l,bottom-t],[right,t,w-right,bottom-t],[0,bottom,w,h-bottom]];
     shade.forEach((el,i)=>{const [x,y,width,height]=rects[i];Object.assign(el.style,{left:x/scale+"px",top:y/scale+"px",width:width/scale+"px",height:height/scale+"px"})});
    };
    update();window.addEventListener("resize",update);window.addEventListener("scroll",update,true);
    cleanupShade.current=()=>{window.removeEventListener("resize",update);window.removeEventListener("scroll",update,true);clear();frame.remove()};
   };
   const instance=driver({
    steps,showProgress:true,progressText:"{{current}} of {{total}}",popoverClass:"cink-tour-popover",
    overlayColor:"var(--cink-tour-overlay)",overlayOpacity:0,stagePadding:12,stageRadius:16,popoverOffset:14,
    animate:false,
    overlayClickBehavior:"none",allowClose:true,allowScroll:true,disableActiveInteraction:true,
    onPopoverRender:decorate,
    onPopoverPositioned:(popover)=>{
     const el=popover.wrapper,scale=documentScale(),gap=12*scale;
     const width=document.documentElement.clientWidth,height=document.documentElement.clientHeight;
     el.style.maxWidth=Math.max(0,(width-2*gap)/scale)+"px";
     const r=el.getBoundingClientRect();
     const target=document.querySelector(".driver-active-element")?.getBoundingClientRect();
     if(!target)return;
     const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,Math.max(min,max)));
     const space=14*scale;
     let x=clamp((target.left+target.right-r.width)/2,gap,width-r.width-gap);
     let y=target.bottom+space;
     let side="top";
     if(y+r.height>height-gap){
      if(target.top-space-r.height>=gap){y=target.top-space-r.height;side="bottom"}
      else if(target.right+space+r.width<=width-gap){x=target.right+space;y=clamp((target.top+target.bottom-r.height)/2,gap,height-r.height-gap);side="left"}
      else if(target.left-space-r.width>=gap){x=target.left-space-r.width;y=clamp((target.top+target.bottom-r.height)/2,gap,height-r.height-gap);side="right"}
      else {y=clamp(y,gap,height-r.height-gap);side=""}
     }
     Object.assign(el.style,{left:x/scale+"px",top:y/scale+"px",right:"auto",bottom:"auto"});
     const arrow=popover.arrow;
     for(const name of ["top","bottom","left","right"])arrow.classList.remove("driver-popover-arrow-side-"+name);
     arrow.style.left="";arrow.style.top="";
     arrow.style.visibility=side?"":"hidden";
     if(side)arrow.classList.add("driver-popover-arrow-side-"+side);
     if(side==="top"||side==="bottom")arrow.style.left=clamp(((target.left+target.right)/2-x)/scale-5,14,r.width/scale-24)+"px";
     if(side==="left"||side==="right")arrow.style.top=clamp(((target.top+target.bottom)/2-y)/scale-5,14,r.height/scale-24)+"px";
    },
    onHighlightStarted:(element)=>{previews.forEach(p=>{p.style.display=p===element?"block":"none"});cleanupShade.current();updateShade(element)},
    onDestroyed:(_element,_step,options)=>{
     dismissedPages.current.add(page);
     cleanupShade.current();releaseInteraction.current();releaseGroups.current();active.current=null;running.current=false;
     queueMicrotask(()=>setTourSample(null));
     if(outcome!=="defer"||options.reason==="done")
      persist(p=>({...p,disabled:outcome==="all"||p.disabled,seen:[...new Set([...p.seen,page])]}));
     if(onMenuReturn)onMenuReturn();else help.current?.focus();
    }
   });
   // The highlighted control is a reference only. Inert also blocks focus and
   // keyboard activation of controls elsewhere in the workspace.
   const root=document.getElementById("root");
   const wasInert=root?.inert??false;
   if(root)root.inert=true;
   // Keep the workspace fixed while the tour is open. Driver may still scroll
   // targets into view programmatically when advancing to the next step.
   const html=document.documentElement;
   const oldOverflow=html.style.overflow;
   html.style.overflow="hidden";
   const guardScroll=(event:WheelEvent|TouchEvent)=>{
    if(!(event.target instanceof Element)||!event.target.closest(".cink-tour-popover"))event.preventDefault();
   };
   window.addEventListener("wheel",guardScroll,{capture:true,passive:false});
   window.addEventListener("touchmove",guardScroll,{capture:true,passive:false});
   const guardKeys=(event:KeyboardEvent)=>{
    const popover=document.querySelector(".cink-tour-popover");
    if(event.key==="Escape"||event.code==="Escape"||event.key==="Esc"){
     event.preventDefault();event.stopImmediatePropagation();instance.destroy();return;
    }
    if(!popover)return;
    event.stopImmediatePropagation();
    if(event.key==="Tab"){
     const buttons=Array.from(popover.querySelectorAll<HTMLButtonElement>("button:not(:disabled):not([aria-disabled='true'])"))
      .filter(b=>b.getClientRects().length>0&&getComputedStyle(b).visibility!=="hidden");
     if(!buttons.length){event.preventDefault();return}
     const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
     if(index<0||(!event.shiftKey&&index===buttons.length-1)||(event.shiftKey&&index===0)){
      event.preventDefault();buttons[event.shiftKey?buttons.length-1:0].focus();
     }
    }
   };
   const guardKeyUp=(event:KeyboardEvent)=>event.stopImmediatePropagation();
   window.addEventListener("keydown",guardKeys,true);
   window.addEventListener("keyup",guardKeyUp,true);
   releaseInteraction.current=()=>{
    window.removeEventListener("keydown",guardKeys,true);window.removeEventListener("keyup",guardKeyUp,true);
    window.removeEventListener("wheel",guardScroll,true);window.removeEventListener("touchmove",guardScroll,true);
    html.style.overflow=oldOverflow;
    if(root)root.inert=wasInert;
    releaseInteraction.current=()=>{};
   };
   active.current=instance;instance.drive();
  }catch(error){
   cleanupShade.current();releaseInteraction.current();releaseGroups.current();
   active.current=null;running.current=false;
   console.error("Unable to start tutorial",error);
   notify("Unable to start the tutorial. Please try again.","error");
   if(onMenuReturn)onMenuReturn();else help.current?.focus();
  }
 },[username,allowed,page,persist,onMenuReturn]);
 useEffect(()=>{
  if(!automaticEnabled||!username||!allowed||!progress||progress.disabled||progress.seen.includes(page)||dismissedPages.current.has(page))return;
  if(progress.revision!=="initial"&&progress.seen.length===0&&page!=="dashboard"){
   location.assign("/ui/dashboard");return;
  }
  const tryStart=()=>{
   // A tour can finish before React commits the progress state update.
   // Consult the current value to avoid starting the same tour again.
   const current=progressRef.current;
   if(!current||current.disabled||current.seen.includes(page)||dismissedPages.current.has(page))return true;
   if(document.querySelector("dialog[open], .driver-active")||!ready(page))return false;
   void start();return true;
  };
  if(tryStart())return;
  const observer=new MutationObserver(()=>{if(tryStart())observer.disconnect()});
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["open","class","hidden"]});
  return()=>observer.disconnect();
 },[automaticEnabled,username,allowed,page,start,progress]);
 useEffect(()=>()=>{generation.current++;cleanupShade.current();active.current?.destroy();releaseInteraction.current();releaseGroups.current();active.current=null;running.current=false},[]);
 if(!allowed||!username)return null;
 return <div className="cink-tour-help">
  <button ref={help} type="button" data-shortcut="tutorial" aria-label="Tutorial help" title={loadError?"Tutorial progress is unavailable":"Tutorial help"} onClick={()=>{onMenuOpen?.();void start()}}>
   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.7 2.7 0 0 1 5.3 1c0 2-2.8 2.5-2.8 4.5M12 17h.01"/></svg>{menuItem&&<span>Tutorial &amp; onboarding</span>}
  </button>

 </div>;
}
