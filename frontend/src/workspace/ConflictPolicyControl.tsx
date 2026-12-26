export type ConflictPolicy = "location_a" | "location_b" | "newest";
export const conflictPolicyLabels:Record<ConflictPolicy,string> = {
 location_a:"Prefer Location A", location_b:"Prefer Location B", newest:"Prefer newest file"
};
const descriptions:Record<ConflictPolicy,string> = {
 location_a:"Location A's version takes priority when both files change.",
 location_b:"Location B's version takes priority when both files change.",
 newest:"The version with the latest modification time takes priority."
};
export function normalizeConflictPolicy(value:unknown):ConflictPolicy {
 return value==="location_b"||value==="newest"?value:"location_a";
}
export function ConflictPolicyControl({value,onChange}:{value:ConflictPolicy;onChange:(value:ConflictPolicy)=>void}) {
 return <div className="conflict-policy-control"><label>When both locations change
  <select value={value} onChange={e=>onChange(normalizeConflictPolicy(e.target.value))}>
   {(Object.entries(conflictPolicyLabels) as [ConflictPolicy,string][]).map(([key,label])=><option key={key} value={key}>{label} — {descriptions[key]}</option>)}
  </select></label><small>{descriptions[value]}</small>
  <small className="info-note">The other version is preserved as a conflict copy. Newest uses modification times and falls back to Location A if they match or are unavailable.</small>
 </div>;
}
