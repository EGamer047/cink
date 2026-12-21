import { useEffect, useState } from "react";
import { palettes, setPalettePreference, setThemePreference, type ThemePreference } from "../theme";
import "./theme-controls.css";

export function ThemeControls(){
 const [,refresh]=useState(0);
 const update=()=>refresh(n=>n+1);
 useEffect(()=>{window.addEventListener("cink-theme-change",update);window.addEventListener("storage",update);return()=>{window.removeEventListener("cink-theme-change",update);window.removeEventListener("storage",update)}},[]);
 const platform=localStorage.getItem("theme")||"dark";
 const unlocked=localStorage.getItem("windows95-unlocked")==="yes";
 function select(mode:"dark"|"light",palette:string){
  const custom=localStorage.getItem("custom-"+mode);
  if(palette==="custom"&&custom)setPalettePreference(mode,palette,custom);
  else setPalettePreference(mode,palette);
  update();
 }
 function changePlatform(value:ThemePreference|"modern"){
  const modern=localStorage.getItem("modernTheme");
  setThemePreference(value==="modern"?(modern==="light"?"light":"dark"):value);
 }
 return <section className="theme-controls">
 <h2>Theme</h2><p>Choose an accent palette for each appearance.</p>
 {(["dark","light"] as const).map(mode=>{
  const selected=localStorage.getItem("palette-"+mode)||"mint";
  const custom=localStorage.getItem("custom-"+mode)||(mode==="dark"?"#54dcba":"#087961");
  return <div className="box" key={mode}><h3>{mode==="dark"?"Dark":"Light"} theme</h3>
  <div className="palette-grid">{[...Object.entries(palettes),["custom",custom]].map(([name,color])=><button type="button" key={name} className="palette-card" style={{"--swatch":color} as React.CSSProperties} aria-pressed={selected===name} onClick={()=>select(mode,name)}><i/>{name==="custom"?"Custom":name}</button>)}</div>
  <label className="custom-color">Custom accent <input type="color" value={custom} onChange={e=>{setPalettePreference(mode,"custom",e.target.value);update()}}/></label></div>
 })}
 {unlocked&&<div className="box platform-controls"><h3>Platform</h3><button type="button" aria-pressed={platform==="windows95"} onClick={()=>changePlatform("windows95")}>Windows 95</button> <button type="button" aria-pressed={platform!=="windows95"} onClick={()=>changePlatform("modern")}>Modern</button></div>}
 </section>
}
