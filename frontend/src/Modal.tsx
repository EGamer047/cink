import "./files/dialogs.css";
import CloseIcon from "./CloseIcon";
import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
export function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const d=ref.current;d?.showModal();return()=>{if(d?.open)d.close()}},[]);
 return createPortal(<dialog ref={ref} className="react-modal" onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
  <header><h2>{title}</h2><button type="button" aria-label="Close dialog" onClick={onClose}><CloseIcon/></button></header>{children}
 </dialog>,document.body);
}
