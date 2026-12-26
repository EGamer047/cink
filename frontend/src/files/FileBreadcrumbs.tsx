import {useLayoutEffect,useRef,useState} from "react";

export function FileBreadcrumbs({names,onSelect}:{names:string[];onSelect:(index:number)=>void}) {
 const root=useRef<HTMLDivElement>(null),measure=useRef<HTMLDivElement>(null);
 const [first,setFirst]=useState(0);
 useLayoutEffect(()=>{
  const el=root.current, ruler=measure.current;
  if(!el||!ruler)return;
  const update=()=>{
   const widths=Array.from(ruler.children).map(n=>n.getBoundingClientRect().width);
   const available=el.clientWidth;
   let start=names.length-1,used=widths[start]||0;
   while(start>0 && used+widths[start-1]+12+(start>1?30:0)<=available) {
    used+=widths[start-1]+12;start--;
   }
   setFirst(Math.max(0,start));
  };
  update();const observer=new ResizeObserver(update);observer.observe(el);observer.observe(ruler);
  return ()=>observer.disconnect();
 },[names]);
 return <div className="fm-crumbs" ref={root}>
  <div className="fm-crumb-measure" ref={measure} aria-hidden="true">{names.map((n,i)=><span key={i}>{n}</span>)}</div>
  {first>0&&<details className="fm-crumb-more"><summary aria-label="Show previous folders">…</summary><div>{names.slice(0,first).map((n,i)=><button key={i} onClick={e=>{e.currentTarget.closest("details")?.removeAttribute("open");onSelect(i)}}>{n}</button>)}</div></details>}
  {names.slice(first).map((n,i)=><span className="fm-crumb-segment" key={first+i}>{i>0&&<span aria-hidden="true">/</span>}<button aria-current={first+i===names.length-1?"location":undefined} title={n} onClick={()=>onSelect(first+i)}>{n}</button></span>)}
 </div>;
}
