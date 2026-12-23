const paths:Record<string,string>={
 database:"M4 6c0-4 16-4 16 0s-16 4-16 0Zm0 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0",
 scheduler:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 3",
 storage:"M4 5h16v14H4zM4 14h16m-5 3h2",
 backup:"M4 7h6l2 2h8v11H4zM12 11v6m-3-3 3 3 3-3",
 token:"M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6zM8 12l3 3 5-6",
 check:"m5 12 4 4L19 6",
 download:"M12 3v12m-5-5 5 5 5-5M4 20h16",
 search:"M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm5 11 5 5",
 folder:"M3 6h7l2 3h9v10H3z"
 ,activity:"M2 12h5l3-8 4 16 3-8h5"
 ,restore:"M4 10a8 8 0 1 1 2 8M4 4v6h6"
 ,alert:"M12 3 2 20h20L12 3Zm0 6v5m0 3h.1"
 ,clock:"M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 3"
 ,file:"M6 3h8l5 5v13H6zM14 3v6h5"
 ,conflict:"M5 4v5c0 4 14 3 14 8v3M19 4v5c0 4-14 3-14 8v3"
 ,copy:"M8 8h12v12H8zM4 16V4h12"
 ,mirror:"M12 3v18M9 6 3 18h6zM15 6l6 12h-6z"
 ,two_way:"M3 7h16l-4-4m4 4-4 4M21 17H5l4-4m-4 4 4 4"
 ,details:"M5 4h14v16H5zM8 8h8M8 12h8M8 16h5"
 ,review:"M6 4h12v17H6zM9 12l2 2 4-5"
 ,arrow:"M4 12h15m-5-5 5 5-5 5"
};
export function FeatureIcon({name}:{name:string}){
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]||paths.check}/></svg>;
}
