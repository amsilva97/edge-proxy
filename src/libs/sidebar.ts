export const SIDEBAR_COOKIE = "sidebar-collapsed";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Collapsed unless the user has chosen to expand it. */
export function isSidebarCollapsed(cookieValue: string | undefined): boolean {
    return cookieValue !== "false";
}

export function sidebarCookie(collapsed: boolean): string {
    return `${SIDEBAR_COOKIE}=${collapsed}; path=/; max-age=${ONE_YEAR_SECONDS}; samesite=lax`;
}
