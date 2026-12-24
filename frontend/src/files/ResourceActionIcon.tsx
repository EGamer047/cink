const actionPaths={edit:"M4 20l4-1L21 6l-4-4L4 15z",remove:"M4 7h16M9 7V3h6v4M6 7l1 14h10l1-14",test:"M8 8l3-3a5 5 0 0 1 7 7l-3 3M16 16l-3 3a5 5 0 0 1-7-7l3-3M8 16l8-8",access:"M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11z"};
export function ActionIcon({name}:{name:keyof typeof actionPaths}) {
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={actionPaths[name]}/></svg>
}
