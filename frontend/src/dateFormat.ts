export function formatDate(value:Date,zone:string,hours:string,date:string){
 const hourCycle=hours==="12"?"h12":"h23";
 try{
 if(["iso","dmy","mdy","dmy-dash","day-month","month-day"].includes(date)){
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(value).map(x=>[x.type,x.value]));
  const month=new Intl.DateTimeFormat("en",{timeZone:zone,month:"short"}).format(value);
  const day:Record<string,string>={iso:parts.year+"-"+parts.month+"-"+parts.day,dmy:parts.day+"/"+parts.month+"/"+parts.year,mdy:parts.month+"/"+parts.day+"/"+parts.year,"dmy-dash":parts.day+"-"+parts.month+"-"+parts.year,"day-month":parts.day+" "+month+" "+parts.year,"month-day":month+" "+parts.day+", "+parts.year};
  return day[date]+" "+new Intl.DateTimeFormat(undefined,{timeZone:zone,hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle}).format(value);
 }
 return new Intl.DateTimeFormat(undefined,{timeZone:zone,weekday:date==="long"?"long":"short",day:"numeric",month:date==="long"?"long":"short",year:"numeric",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle}).format(value);
 }catch{return value.toISOString()}
}
