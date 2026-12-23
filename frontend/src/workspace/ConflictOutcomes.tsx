import {FeatureIcon} from "../FeatureIcon";

export function ConflictOutcomes({logs}:{logs:string}) {
 const entries=logs.split("\n").flatMap(line=>{
  const match=/^Preserved (conflict|remote destination edit): (.+) → (.+)$/.exec(line);
  if(!match)return [];
  return [{original:match[2],backup:match[3],twoWay:match[1]==="conflict"}];
 });
 if(!entries.length)return null;
 return <section className="conflict-outcomes"><h3>Preserved versions</h3>{entries.map((entry,i)=><article className="analysis-entry" data-kind="conflict" key={i}>
  <b><FeatureIcon name="conflict"/> {entry.original}</b>
  <span>{entry.twoWay?"Source version won. The previous destination version was preserved.":"The previous destination version was preserved before replacement."}</span>
  <small>Destination backup · {entry.backup}</small>
 </article>)}</section>;
}
