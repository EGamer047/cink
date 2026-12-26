import { useEffect, useState } from "react";
import { palettes, setPalettePreference, setThemePreference, type ThemePreference } from "../theme";
import "./theme-controls.css";

function ThemeIcon({kind}:{kind:string}){
 const paths:Record<string,string>={dark:"M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z",light:"M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0-6v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2",windows95:"M3 5h18v14H3zM3 9h18m-15-2h1",modern:"M3 4h18v14H3zM8 22h8m-4-4v4"};
 return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[kind]}/></svg>
}
export function ThemeControls({hideHeading=false}:{hideHeading?:boolean}){
 const [,refresh]=useState(0);
 const update=()=>refresh(n=>n+1);
 useEffect(()=>{window.addEventListener("cink-theme-change",update);window.addEventListener("storage",update);return()=>{window.removeEventListener("cink-theme-change",update);window.removeEventListener("storage",update)}},[]);
 const platform=localStorage.getItem("theme")||"dark";
 const appearance=platform==="windows95"?(localStorage.getItem("modernTheme")||"dark"):platform;
 const unlocked=localStorage.getItem("windows95-unlocked")==="yes";
 function select(mode:"dark"|"light",palette:string){
  const custom=localStorage.getItem("custom-"+mode);
  if(palette==="custom")setPalettePreference(mode,palette,custom||(mode==="dark"?"#54dcba":"#087961"));
  else setPalettePreference(mode,palette);
  update();
 }
 function changePlatform(value:ThemePreference|"modern"){
  const modern=localStorage.getItem("modernTheme");
  setThemePreference(value==="modern"?(modern==="light"?"light":"dark"):value);
 }
 return <section className="theme-controls">
 {!hideHeading&&<h2>Theme</h2>}<p className="info-note">Choose your appearance and accent palette.</p>
 <div className="box platform-controls"><h3>Appearance</h3>{(["dark","light"] as const).map(mode=><button key={mode} type="button" aria-pressed={appearance===mode} onClick={()=>setThemePreference(mode)}><ThemeIcon kind={mode}/>{mode==="dark"?"Dark":"Light"}</button>)}</div>
 {(["dark","light"] as const).map(mode=>{
  const selected=localStorage.getItem("palette-"+mode)||"mint";
  const custom=localStorage.getItem("custom-"+mode)||(mode==="dark"?"#54dcba":"#087961");
  return <div className="box" key={mode}><h3>{mode==="dark"?"Dark":"Light"} theme</h3>
  <div className="palette-grid">{[...Object.entries(palettes),["custom",custom]].map(([name,color])=><button type="button" key={name} className="palette-card" style={{"--swatch":color} as React.CSSProperties} aria-pressed={selected===name} onClick={()=>select(mode,name)}><i/>{name==="custom"?"Custom":name}</button>)}</div>
  <label className="custom-color">Custom accent <input type="color" value={custom} onChange={e=>{setPalettePreference(mode,"custom",e.target.value);update()}}/></label></div>
 })}
 {unlocked&&<div className="box platform-controls"><h3>Platform</h3><button type="button" aria-pressed={platform==="windows95"} onClick={()=>changePlatform("windows95")}><ThemeIcon kind="windows95"/>Windows 95</button> <button type="button" aria-pressed={platform!=="windows95"} onClick={()=>changePlatform("modern")}><ThemeIcon kind="modern"/>Modern</button></div>}
 </section>
}
