import type {ReactNode} from "react"
import {Pagination} from "../Pagination"

export function JobListPages({size,page,total,onSize,onPage,children}:{size:number;page:number;total:number;onSize:(size:number)=>void;onPage:(page:number)=>void;children:ReactNode}) {
 const controls=total>0&&<Pagination size={size} page={page} total={total} onSize={onSize} onPage={onPage}/>
 return <>{children}{controls}</>
}
