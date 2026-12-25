import {useRef,useState} from "react";
import {smoothPath} from "./DashboardCharts";
import {bytes} from "../files/fileManagerUtils";
import "./run-speed-graph.css";

export function RunSpeedGraph({samples}:{samples:unknown[]}){
 const rates=samples.map((_,i)=>samples.slice(Math.max(0,i-4),i+1).reduce<number>((sum,v)=>sum+(Number(v)||0),0)/5);
 const max=Math.max(1,...rates);
 const points=rates.map((v,i)=>[i*100/Math.max(1,rates.length-1),92-v/max*80]);
 const path=smoothPath(points);
 const [tip,setTip]=useState<{index:number;x:number;y:number}|null>(null);
 const index=useRef(rates.length-1);
 function show(i:number,rect:DOMRect){
  if(!rates.length)return;
  const n=Math.max(0,Math.min(rates.length-1,i));index.current=n;
  setTip({index:n,x:Math.max(8,Math.min(innerWidth-235,rect.left+(n+.5)*rect.width/rates.length+14)),y:Math.max(8,Math.min(innerHeight-80,rect.top+rect.height/2+14))});
 }
 return <div className="run-graph"><svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{width:"100%",height:120,display:"block"}} role="img" tabIndex={0}
 aria-label="Transfer speed over the last 60 seconds. Use arrow keys to inspect values."
 onPointerMove={e=>{const r=e.currentTarget.getBoundingClientRect();show(Math.floor((e.clientX-r.left)/r.width*rates.length),r)}}
 onPointerLeave={()=>setTip(null)} onFocus={e=>show(rates.length-1,e.currentTarget.getBoundingClientRect())} onBlur={()=>setTip(null)}
 onKeyDown={e=>{if(e.key==="Escape"){setTip(null);return}if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.preventDefault();show(index.current+(e.key==="ArrowLeft"?-1:1),e.currentTarget.getBoundingClientRect())}}}>
 <path d="M0 12H100 M0 52H100 M0 92H100" stroke="var(--edge)" strokeWidth=".6" vectorEffect="non-scaling-stroke" fill="none"/>
 {path&&<><path d={path+" L100 92 L0 92 Z"} fill="var(--mint)" opacity=".15"/><path d={path} stroke="var(--mint)" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none"/></>}
 </svg>
 {tip&&<div className="run-speed-tooltip" role="tooltip" style={{left:tip.x,top:tip.y}}>{rates.length-1-tip.index===0?"Latest":(rates.length-1-tip.index)+"s ago"}<br/>Transfer speed · {bytes(rates[tip.index])}/s</div>}
 <div className="row run-graph-footer"><small>60 seconds ago</small><small>Peak {bytes(max===1?0:max)}/s</small><small>Now</small></div></div>
}
