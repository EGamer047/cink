// The old unscoped history is deliberately never read or attributed to an account.
let currentUser: number | null = null;

export function setNoticeUser(id: number | null) {
  currentUser = id !== null && Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function noticeUser() { return currentUser; }

export function noticeStorageKey(kind: "history" | "observed" | "delivered", id: number | null) {
  return id !== null && Number.isSafeInteger(id) && id > 0
    ? `cink-notifications-v2:${id}:${kind}` : null;
}

export const noticeSessionEvent = "cink-notice-session-change";
export function announceNoticeSession() {
  try { localStorage.setItem(noticeSessionEvent, `${Date.now()}:${Math.random()}`); }
  catch { /* Storage unavailable. */ }
}
