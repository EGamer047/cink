import { createApi, fetchBaseQuery } from "@reduxjs/toolkit/query/react";

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
const cacheable = /^(jobs|status|dashboard(?:\?period=(?:today|week))?|directories|mounts|connections)$/;
function tagsFor(route:string): ("Jobs"|"Sources"|"Directories"|"Runs"|"Status"|"Settings")[] {
  if(route.startsWith("jobs"))return ["Jobs","Status","Runs"];
  if(route.startsWith("connections"))return ["Sources","Directories"];
  if(route.startsWith("directories"))return ["Directories","Jobs"];
  if(route.startsWith("settings"))return ["Settings"];
  return ["Status"];
}
export async function apiRequest<T>(route: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  // Cache only responses that never contain credentials, session tokens or recovery keys.
  if(method==="GET" && !signal && cacheable.test(route)) {
    const {store}=await import("./store");
    try {
      const result=await store.dispatch(apiSlice.endpoints.getResource.initiate(route,{subscribe:false,forceRefetch:true})).unwrap();
      // A concurrent request can leave the query without data. Retry through
      // the direct HTTP path before handing an undefined payload to a view.
      if(result!==undefined)return result as T;
    }
    catch(e) {
      const error=e as {status?:number;data?:{detail?:string}};
      throw new ApiError(error.status||0,error.data?.detail||"Request failed.");
    }
  }
  const response = await fetch("/api/" + route.replace(/^\//, ""), {
    method, credentials: "same-origin", signal,
    headers: { "Content-Type": "application/json", "X-Cink-Request": "1" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(error => {
    if (signal?.aborted) throw error;
    if (signal && response.ok) throw new ApiError(response.status, "Invalid response.");
    return undefined;
  });
  if (!response.ok) {
    if (response.status === 401 && !route.startsWith("auth/")) window.dispatchEvent(new Event("cink-session-expired"));
    throw new ApiError(response.status, typeof data?.detail === "string" ? data.detail : response.statusText);
  }
  if(method!=="GET") {
    const {store}=await import("./store");
    store.dispatch(apiSlice.util.invalidateTags(tagsFor(route)));
  }
  return data as T;
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: "/api/", credentials: "same-origin",
  prepareHeaders: headers => { headers.set("X-Cink-Request", "1"); return headers; }
});
const baseQuery: typeof rawBaseQuery = async (args, context, options) => {
  const result = await rawBaseQuery(args, context, options);
  if (result.error?.status === 401) window.dispatchEvent(new Event("cink-session-expired"));
  return result;
};
export const apiSlice = createApi({
  reducerPath: "cinkApi",
  baseQuery,
  tagTypes: ["Jobs", "Sources", "Directories", "Files", "Settings", "Runs", "Status"],
  endpoints: builder => ({
    getResource: builder.query<unknown,string>({
      query: route=>route,
      providesTags: (_result,_error,route)=>route.startsWith("dashboard")?["Jobs","Runs","Status"]:tagsFor(route)
    }),
    getStatus: builder.query<Record<string, unknown>, void>({
      query: () => "status", providesTags: ["Status"]
    }),
    getSettings: builder.query<Record<string, unknown>, void>({
      query: () => "settings", providesTags: ["Settings"]
    })
  })
});

export const { useGetStatusQuery, useGetSettingsQuery } = apiSlice;

