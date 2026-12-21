export function entryStatus(value:unknown){
 const status=String(value??"Scanned");
 const lower=status.toLowerCase();
 const tone=({"transferred":"mint","transferring":"blue","skipped":"gold","failed":"red","cancelled":"gold"} as Record<string,string>)[lower]??"soft";
 return {status,className:"entry-state "+lower,tone,skipped:status==="Skipped"};
}
export function groupScanEntries(items:Array<Record<string,unknown>>,skipped:boolean){
 return items.filter(item=>entryStatus(item.status).skipped===skipped).reverse();
}

export function finalScanEntries(items:Array<Record<string,unknown>>,cancelled:boolean){
 return cancelled?items.map(item=>["Transferring","Preparing","Verifying"].includes(String(item.status))?{...item,status:"Cancelled"}:item):items;
}
