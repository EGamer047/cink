import "./files/dialogs.css";
import CloseIcon from "./CloseIcon";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
export function Modal({title,onClose,children,wide=false,preview=false}:{title:string;onClose:()=>void;children:ReactNode;wide?:boolean;preview?:boolean}){
 const ref=useRef<HTMLDialogElement>(null);
 const titleId=useId();
 useEffect(()=>{
  const d=ref.current;
  const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
  if(preview)return;
  d?.showModal();
  return()=>{
   if(d?.open)d.close();
   queueMicrotask(()=>{
    const openDialog=document.querySelector("dialog[open]");
    if(!d?.open&&previous?.isConnected&&(!openDialog||openDialog.contains(previous)))previous.focus();
   });
  };
 },[preview]);
 if(preview)return <section className="react-modal cink-tour-modal" aria-hidden="true"><header><h2>{title}</h2><button type="button" aria-label="Close dialog"><CloseIcon/></button></header>{children}</section>;
 return createPortal(<dialog ref={ref} aria-labelledby={titleId} className={wide?"react-modal react-modal-wide":"react-modal"} onCancel={e=>{e.preventDefault();onClose()}}>
  <header><h2 id={titleId}>{title}</h2><button type="button" aria-label="Close dialog" onClick={onClose}><CloseIcon/></button></header>{children}
 </dialog>,document.body);
}
