export const pages = ["dashboard", "sync", "directories", "sources", "files", "settings", "users"] as const;
export type Page = typeof pages[number];
export function legacyPageUrl(page: string) { return "/?ui=legacy#" + encodeURIComponent(page); }
export function pageUrl(page: Page) { return "/ui/" + page; }

