import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
const series=[["success","Succeeded","var(--mint)"],["error","Failed","var(--red)"],["analyzed","Analyzed","var(--purple)"],["cancelled","Cancelled","var(--gold)"],["interrupted","Interrupted","var(--blue)"]];
type Bucket=Record<string,string|number>;
export function smoothPath(points:number[][]){
 if(!points.length)return "";
 return "M"+points[0].join(" ")+points.slice(1).map(([x,y],i)=>{const [px,py]=points[i],mid=(px+x)/2;return " C"+[mid,py,mid,y,x,y].join(" ")}).join("");
}
export function closedAreaPath(path:string, closure:string){
 return path ? path+closure : undefined;
}
export function ChartTooltips(){
 const [tip,setTip]=useState<{text:string;x:number;y:number;container:Element}|null>(null);
 useEffect(()=>{
  const show=(el:Element|null,x:number,y:number)=>{const text=el?.getAttribute("data-chart-tip");setTip(text?{text,container:el?.closest("dialog")||document.body,x:Math.max(8,Math.min(innerWidth-235,x+14)),y:Math.max(8,Math.min(innerHeight-125,y+14))}:null)};
  const move=(e:PointerEvent)=>show((e.target as Element).closest("[data-chart-tip]"),e.clientX,e.clientY);
  const focus=(e:FocusEvent)=>{const el=(e.target as Element).closest("[data-chart-tip]");if(el){const r=el.getBoundingClientRect();show(el,r.left+r.width/2,r.top+r.height/2)}};
  const hide=()=>setTip(null);
  const key=(e:KeyboardEvent)=>{if(e.key==="Escape")hide();if(e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;const el=(e.target as Element).closest("[data-chart-tip]");if(!el)return;const hits=Array.from(el.parentElement?.querySelectorAll<SVGElement>("[data-chart-tip]")??[]);const next=hits[hits.indexOf(el as SVGElement)+(e.key==="ArrowLeft"?-1:1)];if(next){e.preventDefault();next.focus()}};
  document.addEventListener("pointermove",move);document.addEventListener("focusin",focus);document.addEventListener("focusout",hide);document.addEventListener("keydown",key);document.addEventListener("close",hide,true);window.addEventListener("scroll",hide,true);
  return()=>{document.removeEventListener("pointermove",move);document.removeEventListener("focusin",focus);document.removeEventListener("focusout",hide);document.removeEventListener("keydown",key);document.removeEventListener("close",hide,true);window.removeEventListener("scroll",hide,true)};
 },[]);
 return tip?createPortal(<div className="chart-tooltip" role="tooltip" style={{position:"fixed",left:tip.x,top:tip.y,whiteSpace:"pre-line",pointerEvents:"none",zIndex:1000}}>{tip.text}</div>,tip.container):null;
}
export function DashboardCharts({buckets,totals,files,skipped,weekly}:{buckets:Bucket[];totals:Record<string,number>;files:number;skipped:number;weekly:boolean}) {
 const max=4*Math.ceil(Math.max(1,...buckets.map(b=>series.reduce((sum,[k])=>sum+Number(b[k]||0),0)))/4);
 const total=series.reduce((sum,[k])=>sum+(totals[k]||0),0);
 let offset=0;
 const circumference=2*Math.PI*42;
 const segments=series.filter(([k])=>totals[k]>0).map(([k,label,color])=>{const length=totals[k]/total*circumference,start=offset;offset+=length;return {k,label,color,length,start,gap:total===totals[k]?0:Math.min(4,length*.35)}});
 return <>
 <article><header><h2>Sync activity</h2><small>{weekly?"Daily":"Every 3 hours"}</small></header>
 <div className="activity-chart"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Sync outcomes by time period">
 <defs>{series.map(([k,,color])=><linearGradient key={k} id={"react-activity-"+k} x1="0" y1="0" x2="0" y2="1"><stop stopColor={color} stopOpacity=".32"/><stop offset="1" stopColor={color} stopOpacity=".02"/></linearGradient>)}</defs>
 {[8,29.5,51,72.5,94].map(y=><path key={y} d={"M0 "+y+"H100"} stroke="var(--edge)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke"/>)}
 {series.filter(([k])=>buckets.some(b=>b[k])).map(([k,,color])=>{const pts=buckets.map((b,i)=>[4+i*92/Math.max(1,buckets.length-1),94-86*Number(b[k]||0)/max]);const path=smoothPath(pts);return <g key={k}><path d={path+" L96 94 L4 94 Z"} fill={"url(#react-activity-"+k+")"}/><path d={path} stroke={color} strokeWidth="2.5" fill="none" vectorEffect="non-scaling-stroke"/>{pts.map(([x,y],i)=><circle key={i} cx={x} cy={y} r="1.15" fill={color}/>)}</g>})}
 {buckets.map((b,i)=><rect key={i} x={i*100/buckets.length} y="0" width={100/buckets.length} height="100" fill="transparent" tabIndex={0} data-chart-tip={String(b.label)+"\n"+series.map(([k,l])=>l+" · "+(b[k]||0)).join("\n")}/>)}
 </svg><div className="chart-labels">{buckets.map((b,i)=><small key={i}>{String(b.label)}</small>)}</div></div>
 <div className="legend">{series.map(([k,label,color])=><span key={k}><i style={{background:color}}/> {label} <b>{Number(totals[k]||0).toLocaleString()}</b></span>)}</div></article>
 <article><header><h2>Run outcomes</h2><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12h5l3-8 4 16 3-8h5"/></svg></header>
 <div className="react-donut-wrap"><svg viewBox="0 0 100 100" role="img" aria-label={"Run outcomes, "+total+" finished runs"}>
 <defs>{series.map(([k,,color])=><linearGradient key={k} id={"react-outcome-"+k} x1="0" y1="0" x2="1" y2="1"><stop stopColor={color}/><stop offset="1" stopColor={"color-mix(in srgb,"+color+",white 25%)"}/></linearGradient>)}</defs>
 <circle cx="50" cy="50" r="42" fill="none" stroke="var(--hover)" strokeWidth="9"/>
 <g transform="rotate(-90 50 50)">{segments.map(s=><circle key={s.k} cx="50" cy="50" r="42" fill="none" stroke={"url(#react-outcome-"+s.k+")"} strokeWidth="9" strokeLinecap="round" strokeDasharray={(s.length-s.gap)+" "+(circumference-s.length+s.gap)} strokeDashoffset={-s.start} tabIndex={0} data-chart-tip={s.label+" · "+totals[s.k]+" runs"}/>)}</g>
 </svg><div className="react-donut-label"><strong>{total.toLocaleString()}</strong><small>Finished runs</small></div></div>
 <div className="row" style={{justifyContent:"space-around"}}><div><b>{files.toLocaleString()}</b><small>Files transferred</small></div><div><b>{skipped.toLocaleString()}</b><small>Skipped files</small></div></div></article></>
}
