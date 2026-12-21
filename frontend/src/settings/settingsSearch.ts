export function matchesSettings(text:string,query:string) {
 const terms=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
 return terms.every(term=>text.toLocaleLowerCase().includes(term));
}

export function searchableSettingsText(element:Element) {
 const copy=element.cloneNode(true) as Element;
 copy.querySelectorAll("option,select,textarea,#log-entries,#resource-panel,#sync-usage,script,style").forEach(node=>node.remove());
 return copy.textContent||"";
}
