import {useState} from "react";
export function PasswordField({label,value,set,required=true,autoComplete="current-password",name}:{label:string;value:string;set:(v:string)=>void;required?:boolean;autoComplete?:string;name?:string}){
 const [visible,setVisible]=useState(false);
 return <label>{label}<span className="password-wrap"><input name={name} type={visible?"text":"password"} value={value} onChange={e=>set(e.target.value)} required={required} minLength={autoComplete==="new-password"&&required?12:undefined} maxLength={1024} autoComplete={autoComplete}/>
 <button type="button" className="password-preview" aria-label={(visible?"Hide":"Show")+(name?" "+label.toLowerCase():" password")} aria-pressed={visible} onClick={()=>setVisible(!visible)}>
 <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={visible?"M3 3l18 18M17 17c-2 2-7 2-10-1-2-2-4-4-5-4 1-2 3-4 5-5M10 5c7-1 12 7 12 7l-3 4":"M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0"} /></svg>
 </button></span></label>
}
export function Switch({children,checked,onChange}:{children:React.ReactNode;checked:boolean;onChange:(v:boolean)=>void}){
 return <label className="switch"><input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)}/><span className="switch-track" aria-hidden="true"/>{children}</label>
}
