type SearchableJob = {
 name: string
 source_path?: string | null
 dest_path?: string | null
 source_mount?: string | null
 dest_mount?: string | null
 source_restricted?: unknown
 dest_restricted?: unknown
}

export function selectJobPage<T extends SearchableJob>(jobs:T[], search:string, requestedPage:number, pageSize=50, labels:(job:T)=>string[]=()=>[]) {
 const query=search.trim().toLocaleLowerCase()
 const matches=!query?jobs:jobs.filter(job=>[job.name,
  ...(!job.source_restricted?[job.source_path,job.source_mount]:[]),
  ...(!job.dest_restricted?[job.dest_path,job.dest_mount]:[]),...labels(job)]
  .some(value=>String(value||"").toLocaleLowerCase().includes(query)))
 const pageCount=Math.max(1,Math.ceil(matches.length/pageSize))
 const page=Math.max(0,Math.min(requestedPage,pageCount-1))
 return {count:matches.length,page,pageCount,items:matches.slice(page*pageSize,(page+1)*pageSize)}
}
