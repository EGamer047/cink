const messages = new WeakMap<HTMLElement,HTMLElement>();
let sequence=0;
type Control=HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
export function validationMessage(input:Control){
 const v=input.validity;
 if(v.valueMissing)return "This field is required.";
 if(v.tooShort)return "Enter at least "+(input as HTMLInputElement).minLength+" characters.";
 if(v.rangeUnderflow||v.rangeOverflow){
  const field=input as HTMLInputElement;
  return "Enter a value between "+field.min+" and "+field.max+".";
 }
 if(v.patternMismatch)return "Enter a value in the requested format.";
 if(v.typeMismatch)return "Enter a valid "+(input.type==="email"?"email address":"value")+".";
 return "Check this value.";
}
function clearError(input:HTMLElement){
 const error=messages.get(input);if(!error)return;
 const ids=(input.getAttribute("aria-describedby")||"").split(/\s+/).filter(id=>id&&id!==error.id);
 if(ids.length)input.setAttribute("aria-describedby",ids.join(" "));else input.removeAttribute("aria-describedby");
 input.removeAttribute("aria-invalid");error.remove();messages.delete(input);
}
export function validateForm(form:HTMLFormElement){
 let first:Control|null=null;
 for(const item of Array.from(form.elements)){
  if(!(item instanceof HTMLInputElement||item instanceof HTMLSelectElement||item instanceof HTMLTextAreaElement)||!item.willValidate)continue;
  clearError(item);
  if(item.validity.valid)continue;
  const error=document.createElement("small");error.className="field-error";error.id="cink-field-error-"+(++sequence);error.textContent=validationMessage(item);
  const anchor=item.closest(".password-wrap")||item;
  anchor.insertAdjacentElement("afterend",error);
  item.setAttribute("aria-invalid","true");
  item.setAttribute("aria-describedby",[(item.getAttribute("aria-describedby")||""),error.id].filter(Boolean).join(" "));
  messages.set(item,error);first??=item;
 }
 if(first){first.focus();first.scrollIntoView({block:"nearest"});return false}
 return true;
}
export function installFormValidation(){
 const prepare=(node:Node)=>{
  if(node instanceof HTMLFormElement)node.noValidate=true;
  if(node instanceof Element)node.querySelectorAll("form").forEach(form=>{form.noValidate=true});
 };
 prepare(document.documentElement);
 const observer=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(prepare)));
 observer.observe(document.documentElement,{childList:true,subtree:true});
 const submit=(event:Event)=>{if(event.target instanceof HTMLFormElement&&!validateForm(event.target)){event.preventDefault();event.stopImmediatePropagation()}};
 const change=(event:Event)=>{if(event.target instanceof HTMLElement)clearError(event.target)};
 document.addEventListener("submit",submit,true);document.addEventListener("input",change,true);document.addEventListener("change",change,true);
 return()=>{observer.disconnect();document.removeEventListener("submit",submit,true);document.removeEventListener("input",change,true);document.removeEventListener("change",change,true)};
}
