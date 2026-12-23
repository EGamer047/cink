import { readClockPreferences } from "./clockPreferences";

export function formatDate(value:Date,zone:string,hours:string,date:string){
 if(Number.isNaN(value.getTime()))return "—";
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

const defaultClock={timezone:"UTC",clock_hours:"24",clock_date:"short"};
export function displayTimestamp(value:Date){
 const c=readClockPreferences()||defaultClock;
 return formatDate(value,c.timezone,c.clock_hours,c.clock_date);
}
export function displayTime(value:Date){
 const c=readClockPreferences()||defaultClock;
 try{return new Intl.DateTimeFormat(undefined,{timeZone:c.timezone,hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:c.clock_hours==="12"?"h12":"h23"}).format(value)}
 catch{return Number.isNaN(value.getTime())?"—":value.toISOString()}
}
export function displayDate(value:Date){
 const c=readClockPreferences()||defaultClock;
 try{
  const parts=Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:c.timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(value).map(x=>[x.type,x.value]));
  const month=new Intl.DateTimeFormat("en",{timeZone:c.timezone,month:"short"}).format(value);
  const dates:Record<string,string>={iso:`${parts.year}-${parts.month}-${parts.day}`,dmy:`${parts.day}/${parts.month}/${parts.year}`,mdy:`${parts.month}/${parts.day}/${parts.year}`,"dmy-dash":`${parts.day}-${parts.month}-${parts.year}`,"day-month":`${parts.day} ${month} ${parts.year}`,"month-day":`${month} ${parts.day}, ${parts.year}`};
  return dates[c.clock_date]||new Intl.DateTimeFormat(undefined,{timeZone:c.timezone,weekday:c.clock_date==="long"?"long":"short",day:"numeric",month:c.clock_date==="long"?"long":"short",year:"numeric"}).format(value);
 }catch{return Number.isNaN(value.getTime())?"—":value.toISOString()}
}
