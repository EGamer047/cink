import {Button} from "@chakra-ui/react";
export function RefreshButton({onClick,disabled=false}:{onClick:()=>void;disabled?:boolean}){
 return <Button type="button" variant="outline" aria-label="Refresh" title="Refresh" disabled={disabled} onClick={onClick}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6"/></svg></Button>
}
