// The selected time starts a new repeat window on each allowed day.
export function hourlyCronField(hour:number, step:number) {
 if(!Number.isInteger(hour)||hour<0||hour>23||!Number.isInteger(step)||step<1||step>24)throw Error("Invalid hourly schedule.");
 return step>23-hour?String(hour):`${hour}-23/${step}`;
}

export function schedule(j: {cron?:unknown;interval?:number}){
 if(!j.cron){
  if(!j.interval)return 'Manual only'
  const [n,unit]=j.interval%3600===0?[j.interval/3600,'hour']:j.interval%60===0?[j.interval/60,'minute']:[j.interval,'second']
  return `Every ${n} ${unit}${n===1?'':'s'}`
 }
 const [minute,hour,day,month,weekday]=String(j.cron).trim().split(/\s+/)
 if(month!=='*'||!weekday)return 'Advanced schedule'
 const days:Record<string,string>={mon:'Monday',tue:'Tuesday',wed:'Wednesday',thu:'Thursday',fri:'Friday',sat:'Saturday',sun:'Sunday'}
 const dayName=(d:string)=>days[d.toLowerCase()]||['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'][Number(d)]||d
 const dayText=weekday==='*'?'every day':weekday.split(',').map(d=>d.includes('-')?d.split('-').map(dayName).join(' through '):dayName(d)).join(', ')
 const clock=/^\d+$/.test(hour)&&/^\d+$/.test(minute)?`${hour.padStart(2,'0')}:${minute.padStart(2,'0')}`:null
 if(day!=='*'&&/^\d+$/.test(day)&&clock&&weekday==='*')return `Day ${day} of each month at ${clock}`
 if(day!=='*')return 'Advanced schedule'
 if(clock)return `${dayText==='every day'?'Every day':dayText} at ${clock}`
 const hourlyRange=/^(\d+)-23\/(\d+)$/.exec(hour)
 if(hourlyRange&&/^\d+$/.test(minute)){
  const start=Number(hourlyRange[1]),step=Number(hourlyRange[2]);
  if(start<23&&step>=1&&step<24){
   const last=start+Math.floor((23-start)/step)*step,minuteText=minute.padStart(2,'0');
   return `Every ${step} hour${step===1?'':'s'} from ${String(start).padStart(2,'0')}:${minuteText} to ${String(last).padStart(2,'0')}:${minuteText}`+(weekday==='*'?'':` · ${dayText}`);
  }
 }
 if(hour==='*'&&/^\d+$/.test(minute))return `Every hour at minute ${minute.padStart(2,'0')}`+(weekday==='*'?'':` · ${dayText}`)
 if(minute==='*'&&hour==='*')return 'Every minute'+(weekday==='*'?'':` · ${dayText}`)
 if(/^\*\/\d+$/.test(minute)&&hour==='*'){
  const step=Number(minute.slice(2))
  if(step<1||step>59)return 'Advanced schedule'
  const values=Array.from({length:Math.ceil(60/step)},(_,i)=>String(i*step).padStart(2,'0'))
  return (60%step===0?`Every ${step} minute${step===1?'':'s'}`:`At minutes ${values.join(' and ')} each hour`)+(weekday==='*'?'':` · ${dayText}`)
 }
 if(/^\*\/\d+$/.test(hour)&&/^\d+$/.test(minute)){
  const step=Number(hour.slice(2))
  if(step>0&&24%step===0)return `Every ${step} hour${step===1?'':'s'} at :${minute.padStart(2,'0')}`+(weekday==='*'?'':` · ${dayText}`)
 }
 return 'Advanced schedule'
}
