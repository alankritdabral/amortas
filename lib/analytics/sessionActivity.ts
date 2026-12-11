"use client";

/**
 * Tracks what a visitor did during the current tab's session — pages visited (with dwell time
 * and max scroll depth) and clicks — so that when a lead is saved (qualified or junk), staff can
 * see the path that led to it. Unlike attribution.ts, this is NOT gated by analytics consent:
 * it only ever leaves the browser when a lead is actually submitted, as part of that lead's own
 * payload, the same as every other field on the form.
 */

const STORAGE_KEY = "amortas_session_activity";
const MAX_PAGES = 40;
const MAX_CLICKS = 60;
const SCROLL_THROTTLE_MS = 500;

type PageEntry = { path: string; enteredAt: number; leftAt: number; maxScrollPct: number };
type ClickEntry = { path: string; label: string; at: number };
type SessionActivity = {
  entryPath?: string;
  referrer?: string;
  pages: PageEntry[];
  clicks: ClickEntry[];
};

function safeStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.sessionStorage;
  } catch {
    return null;
  }
}

function read(): SessionActivity {
  try {
    const raw = safeStorage()?.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw) as SessionActivity;
  } catch {
    // fall through to a fresh log
  }
  return { pages: [], clicks: [] };
}

function write(data: SessionActivity): void {
  try {
    safeStorage()?.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage unavailable (private browsing, quota, blocked site data): the
    // log is lost for this tab, which is acceptable — never throw.
  }
}

function currentScrollPct(): number {
  const doc = document.documentElement;
  const scrollable = doc.scrollHeight - doc.clientHeight;
  if (scrollable <= 0) return 100;
  return Math.min(100, Math.max(0, Math.round(((window.scrollY || doc.scrollTop) / scrollable) * 100)));
}

function safeReferrer(): string | undefined {
  try {
    return document.referrer || undefined;
  } catch {
    return undefined;
  }
}

function labelFor(el: Element | null): string {
  const target = el?.closest("button, a, [role=button], input[type=submit]") as HTMLElement | null;
  if (!target) return "other";
  const text = target.getAttribute("aria-label") || target.textContent || target.getAttribute("data-track") || target.tagName.toLowerCase();
  return text.trim().replace(/\s+/g, " ").slice(0, 60) || target.tagName.toLowerCase();
}

let scrollTimer: ReturnType<typeof setTimeout> | null = null;
let listenersAttached = false;

function onScroll(): void {
  if (scrollTimer) return;
  scrollTimer = setTimeout(() => {
    scrollTimer = null;
    const data = read();
    const last = data.pages[data.pages.length - 1];
    if (!last) return;
    last.maxScrollPct = Math.max(last.maxScrollPct, currentScrollPct());
    last.leftAt = Date.now();
    write(data);
  }, SCROLL_THROTTLE_MS);
}

function onClick(e: MouseEvent): void {
  const data = read();
  const path = data.pages[data.pages.length - 1]?.path ?? window.location.pathname;
  data.clicks.push({ path, label: labelFor(e.target as Element), at: Date.now() });
  if (data.clicks.length > MAX_CLICKS) data.clicks.splice(0, data.clicks.length - MAX_CLICKS);
  write(data);
}

/** Starts session-wide tracking (first page, scroll, clicks). Call once on first client render. */
export function initSessionActivity(): void {
  if (typeof window === "undefined") return;
  const data = read();
  if (data.pages.length === 0) {
    data.entryPath = window.location.pathname;
    data.referrer = safeReferrer();
    data.pages.push({ path: window.location.pathname, enteredAt: Date.now(), leftAt: Date.now(), maxScrollPct: currentScrollPct() });
    write(data);
  }
  if (!listenersAttached) {
    listenersAttached = true;
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("click", onClick, { capture: true });
  }
}

/** Records a new page in the session log. Call on every client-side navigation. */
export function recordPageView(pathname: string): void {
  if (typeof window === "undefined") return;
  const data = read();
  const now = Date.now();
  const last = data.pages[data.pages.length - 1];
  if (last?.path === pathname) return;
  if (last) last.leftAt = now;
  data.pages.push({ path: pathname, enteredAt: now, leftAt: now, maxScrollPct: 0 });
  if (data.pages.length > MAX_PAGES) data.pages.splice(0, data.pages.length - MAX_PAGES);
  write(data);
}

/** Reads back the session's activity log so far, for attaching to a lead being submitted. */
export function getSessionActivity(): SessionActivity {
  const data = read();
  const last = data.pages[data.pages.length - 1];
  if (last) last.leftAt = Date.now();
  return data;
}
