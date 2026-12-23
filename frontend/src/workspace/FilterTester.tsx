import {useState} from "react";
import {apiRequest} from "../api";
import {FeatureIcon} from "../FeatureIcon";

export function FilterTester({rules,include,exclude}:{rules:Record<string,unknown>;include:string;exclude:string}){
 const [path,setPath]=useState(""),[size,setSize]=useState(""),[age,setAge]=useState("");
 const [result,setResult]=useState(""),[error,setError]=useState("");
 async function test(){setResult("");setError("");try{
  const r=await apiRequest<{included:boolean;reason:string}>("operations/filter-test","POST",{
   path,size_mib:size===""?null:Number(size),age_minutes:age===""?null:Number(age),rules,include,exclude});
  setResult((r.included?"Included · ":"Excluded · ")+r.reason);
 }catch(e){setError((e as Error).message)}}
 return <details className="operations-tools filter-tester"><summary><FeatureIcon name="search"/>Test file filters</summary>
 <label>Relative file path<input value={path} onChange={e=>setPath(e.target.value)} placeholder="media/example.mkv"/></label>
 <label>Size in MiB (optional)<input type="number" min="0" value={size} onChange={e=>setSize(e.target.value)}/></label>
 <label>Age in minutes (optional)<input type="number" min="0" value={age} onChange={e=>setAge(e.target.value)}/></label>
 <button type="button" disabled={!path||size!==""&&Number(size)<0||age!==""&&Number(age)<0} onClick={()=>void test()}>Test filters</button>
 {result&&<p role="status">{result}</p>}{error&&<p role="alert">{error}</p>}
 </details>
}
