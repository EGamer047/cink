import {Button,Flex,Text} from "@chakra-ui/react";
export function Pagination({size,page,total,onSize,onPage}:{size:number;page:number;total:number;onSize:(n:number)=>void;onPage:(n:number)=>void}){
 const pages=Math.max(1,Math.ceil(total/size)),current=Math.min(page,pages-1);
 return <Flex className="shared-pagination" justify="space-between" align="center" wrap="wrap" gap="2" borderTopWidth="1px" pt="3">
 <label>Records per page <select value={size} onChange={e=>onSize(Number(e.target.value))}>{[20,50,100].map(n=><option key={n}>{n}</option>)}</select></label>
 <Text>Page {(current+1).toLocaleString()} of {pages.toLocaleString()} · {total.toLocaleString()} {total===1?"record":"records"}</Text>
 <Flex gap="2"><Button disabled={!current} onClick={()=>onPage(current-1)}>Previous</Button><Button disabled={current===pages-1} onClick={()=>onPage(current+1)}>Next</Button></Flex></Flex>
}
