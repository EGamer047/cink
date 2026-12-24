import {useRef,useState} from "react";
import {Input} from "@chakra-ui/react";
import "./bandwidth-control.css";

type Period={start:string;end:string;color:number};
export type Bandwidth={rate_kib:number;scheduled_kib:number|null;periods:Period[]};
type LegacyBandwidth=Partial<Omit<Bandwidth,"periods">>&{periods?:Array<Omit<Period,"color">&{color?:number}>;start?:string;end?:string};
const defaultPeriod=()=>({start:"09:00",end:"17:00",color:0});
export function normalizeBandwidth(value:LegacyBandwidth={}):Bandwidth {
 const raw=value.periods??(value.start&&value.end?[{start:value.start,end:value.end}]:[]);
 const used=new Set(raw.map(p=>p.color).filter((c):c is number=>c!==undefined));
 const periods=raw.map(p=>{
  if(p.color!==undefined)return {...p,color:p.color};
  const color=[0,1,2,3,4].find(c=>!used.has(c))??0;used.add(color);return {...p,color};
 });
 return {rate_kib:value.rate_kib??0,scheduled_kib:value.scheduled_kib??null,periods};
}
function minute(value:string){
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return NaN;
 const [h,m]=value.split(":").map(Number);return h*60+m;
}
function ranges(p:Period):[number,number][]{
 const a=minute(p.start),b=minute(p.end);
 if(!Number.isFinite(a)||!Number.isFinite(b)||a===b)return [];
 return a<b?[[a,b]]:([[a,1440],[0,b]] as [number,number][]).filter(([x,y])=>x<y);
}
export function bandwidthError(value:Bandwidth){
 if(!Number.isInteger(value.rate_kib)||value.rate_kib<0||value.rate_kib>10485760)return "Enter a valid normal rate.";
 if(value.scheduled_kib===null)return "";
 if(!Number.isInteger(value.scheduled_kib)||value.scheduled_kib<0||value.scheduled_kib>10485760)return "Enter a valid scheduled rate.";
 if(!value.periods.length||value.periods.length>5)return "Use between one and five periods.";
 const used:[number,number][]=[];
 for(const p of value.periods){
  const parts=ranges(p);
  if(!parts.length)return "Choose different From and Until times for each period.";
  if(parts.some(([a,b])=>used.some(([c,d])=>a<d&&c<b)))return "Scheduled periods cannot overlap.";
  used.push(...parts);
 }
 return "";
}
const clock=(m:number)=>String(Math.floor(m/60)%24).padStart(2,"0")+":"+String(m%60).padStart(2,"0");
function RateIcon({scheduled=false}:{scheduled?:boolean}){
 return <svg className="bandwidth-rate-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
  <path d={scheduled?"M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm0-15v5l3 2":"M3.34 19a10 10 0 1 1 17.32 0M12 14l4-4"}/>
 </svg>;
}
export function BandwidthControl({value,onChange}:{value:Bandwidth;onChange:(v:Bandwidth)=>void}){
 const previousNormal=useRef(1024),previousSchedule=useRef<Bandwidth|null>(null);
 const [normalEnabled,setNormalEnabled]=useState(value.rate_kib>0);
 const active=value.scheduled_kib!==null,error=bandwidthError(value);
 const update=(patch:Partial<Bandwidth>)=>onChange({...value,...patch});
 function add(){
  if(value.periods.length>=5)return;
  const occupied=value.periods.flatMap(ranges);
  let start=0;
  while(start<1440&&occupied.some(([a,b])=>start>=a&&start<b))start++;
  const end=Math.min(start+60,...occupied.filter(([a])=>a>start).map(([a])=>a),1440);
  const available=[0,1,2,3,4].filter(c=>!value.periods.some(p=>p.color===c));
  const color=available[Math.floor(Math.random()*available.length)]??0;
  const period=start<end?{start:clock(start),end:clock(end),color}:{start:"",end:"",color};
  update({periods:[...value.periods,period]});
 }
 function remove(index:number){
  const periods=value.periods.filter((_,i)=>i!==index);
  update(periods.length?{periods}:{periods:[],scheduled_kib:null});
 }
 return <div className="bandwidth-control">
  <div className="bandwidth-rates">
   <div className="bandwidth-rate"><span className="bandwidth-rate-label"><RateIcon/>Normal rate</span>
    <label className="switch"><input type="checkbox" aria-label="Enable normal rate limit" checked={normalEnabled} onChange={e=>{setNormalEnabled(e.target.checked);if(!e.target.checked)previousNormal.current=value.rate_kib;update({rate_kib:e.target.checked?previousNormal.current||1024:0})}}/><span className="switch-track" aria-hidden="true"/></label>
    <Input aria-label="Normal rate in KiB/s" type="number" min={0} max={10485760} value={value.rate_kib} disabled={!normalEnabled} onChange={e=>update({rate_kib:Number(e.target.value)})}/><small>KiB/s</small>
   </div>
   <div className="bandwidth-rate"><span className="bandwidth-rate-label"><RateIcon scheduled/>Scheduled rate</span>
    <label className="switch"><input type="checkbox" aria-label="Enable scheduled rate" checked={active} onChange={e=>{
      if(!e.target.checked){previousSchedule.current=value;update({scheduled_kib:null,periods:[]})}
      else update({scheduled_kib:previousSchedule.current?.scheduled_kib??512,periods:previousSchedule.current?.periods.length?previousSchedule.current.periods:[defaultPeriod()]});
    }}/><span className="switch-track" aria-hidden="true"/></label>
    <Input aria-label="Scheduled rate in KiB/s" type="number" min={0} max={10485760} value={value.scheduled_kib??""} disabled={!active} onChange={e=>update({scheduled_kib:Number(e.target.value)})}/><small>KiB/s</small>
   </div>
  </div>
  {active&&<>
   <div className="bandwidth-timeline" role="img" aria-label={"Daily schedule: "+value.periods.map(p=>p.start+" to "+p.end).join(", ")}>
    {value.periods.flatMap((p,i)=>ranges(p).map(([a,b],j)=><span className={"bandwidth-color-"+p.color} key={i+":"+j} style={{left:a/14.4+"%",width:(b-a)/14.4+"%"}}/>))}
   </div>
   <div className="bandwidth-scale" aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span></div>
   <div className="bandwidth-period-heading"><span aria-hidden="true"/><span>From</span><span>Until</span><button type="button" aria-label="Add period" title="Maximum five periods" disabled={value.periods.length>=5} onClick={add}>＋</button></div>
   {value.periods.map((p,i)=><div className="bandwidth-period" key={i}>
    <span className={"bandwidth-swatch bandwidth-color-"+p.color} aria-hidden="true"/>
    {(["start","end"] as const).map(k=><Input key={k} type="time" required aria-label={`Period ${i+1} ${k==="start"?"from":"until"}`} value={p[k]} onChange={e=>update({periods:value.periods.map((old,j)=>j===i?{...old,[k]:e.target.value}:old)})}/>)}
    <button type="button" className="bandwidth-remove" aria-label={`Remove period ${i+1}`} title="Remove period" onClick={()=>remove(i)}>
     <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>
    </button>
   </div>)}
   <small>Up to five daily periods. Times use the application time zone.</small>
  </>}
  <small>Zero means unlimited. Parallel transfers share the job rate.</small>
  {error&&<small role="alert" className="bandwidth-error">{error}</small>}
 </div>;
}
