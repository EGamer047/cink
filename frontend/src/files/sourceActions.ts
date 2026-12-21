import { sourceRequest } from "./sourceRequest";
export async function removeSavedSource(id:string,closeConfirmation:()=>void){
 closeConfirmation();
 return sourceRequest("connections/"+encodeURIComponent(id),"DELETE");
}
