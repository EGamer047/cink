import {useEffect,useState} from "react";
import {Box,Button,Heading,Text,Stack} from "@chakra-ui/react";
import {apiRequest} from "../api";
import "./changelog.css";

type Release={version:string;date?:string|null;summary:string;changes:Record<string,string[]>};

function releaseDate(value?:string|null) {
 if(!value)return null;
 const date=new Date(value+"T12:00:00");
 return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat(undefined,{month:"long",day:"numeric",year:"numeric"}).format(date);
}

export function Changelog() {
 const [data,setData]=useState<{version:string;releases:Release[]}|null>(null),[error,setError]=useState("");
 const load=()=>{setError("");void apiRequest<{version:string;releases:Release[]}>("changelog").then(setData).catch(e=>setError(e.message))};
 useEffect(load,[]);
 return <Stack gap="4" className="release-notes">
  <Text className="info-note">Release history and improvements for Cink Stor.</Text>
  {error?<><Text role="alert">{error}</Text><Button onClick={load}>Retry</Button></>:!data?<Text>Loading release notes…</Text>:data.releases.map(r=>
   <Box key={r.version} borderWidth="1px" rounded="lg" className="release-card">
    <details open={r.version===data.version}>
     <summary className="release-heading">
      <span className="release-title">Cink Stor {r.version}</span>
      {r.version===data.version&&<span className="release-current">Current version</span>}
      {r.date&&<time dateTime={r.date}>{releaseDate(r.date)}</time>}
     </summary>
     <div className="release-body">
      <Text className="release-description">{r.summary}</Text>
      {Object.entries(r.changes||{}).filter(([,items])=>items.length>0).map(([type,items])=>
       <section className="release-section" key={type}>
        <Heading size="sm">{type}</Heading>
        <ul>{items.map((item,i)=><li key={i}>{item}</li>)}</ul>
       </section>)}
     </div>
    </details>
   </Box>)}
 </Stack>;
}
