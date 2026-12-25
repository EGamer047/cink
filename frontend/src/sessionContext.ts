import {createContext, useContext} from "react";

export type WorkspaceSession = {
 authenticated:boolean; mfa_required:boolean; must_change?:boolean; force_mfa?:boolean;
 mfa_enabled?:boolean; username?:string; role?:string; user_id?:number;
 avatar?:{png?:string;seed?:string}|null; version?:string;
};
export const SessionContext=createContext<WorkspaceSession|null>(null);
export function useWorkspaceSession(){return useContext(SessionContext)}
