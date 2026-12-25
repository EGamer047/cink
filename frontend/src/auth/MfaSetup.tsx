import {useState} from "react";
import "./mfaSetup.css";

export function CopyValue({value,label,hideValue=false}:{value:string;label:string;hideValue?:boolean}) {
 const [status,setStatus]=useState("");
 async function copy(){
  try{await navigator.clipboard.writeText(value);setStatus("Copied")}
  catch{setStatus("Copy unavailable. Select the text to copy it.")}
 }
 return <div className="mfa-copy">{!hideValue&&<code tabIndex={0}>{value}</code>}<button type="button" onClick={()=>void copy()}>{label}</button><small role="status">{status}</small></div>;
}

export function MfaSetupGuide({qr,secret}:{qr:string;secret:string}){
 return <div className="cink-mfa-guide">
  <section><h3>1. Add your authenticator</h3><p className="info-note">Open your authenticator app and scan this code.</p>
   <div className="mfa-qr"><img src={qr} alt="Authenticator QR code"/></div>
  </section>
  <details><summary>Enter setup key manually</summary><p className="info-note">Enter this key in your authenticator app.</p><CopyValue value={secret} label="Copy setup key"/></details>
  <section><h3>2. Verify your code</h3><p className="info-note">Enter the six-digit code shown in your app.</p></section>
 </div>;
}

export function RecoveryCodeList({codes}:{codes:string[]}){
 return <div className="cink-mfa-guide"><p className="info-note">Store these recovery codes securely. Each can be used once.</p>
  <div className="mfa-code-grid">{codes.map(code=><code key={code}>{code}</code>)}</div>
  <CopyValue value={codes.join("\n")} label="Copy recovery codes" hideValue/>
 </div>;
}
