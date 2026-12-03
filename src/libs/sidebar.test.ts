import { describe, it, expect } from "vitest";
import { isSidebarCollapsed, sidebarCookie, SIDEBAR_COOKIE } from "./sidebar";

describe("isSidebarCollapsed", () => {
    it("is collapsed when no cookie is set", () => {
        expect(isSidebarCollapsed(undefined)).toBe(true);
    });
    it("is expanded only when the cookie says false", () => {
        expect(isSidebarCollapsed("false")).toBe(false);
        expect(isSidebarCollapsed("true")).toBe(true);
        expect(isSidebarCollapsed("garbage")).toBe(true);
    });
});

describe("sidebarCookie", () => {
    it("stores the state site-wide for a year", () => {
        const c = sidebarCookie(false);
        expect(c.startsWith(`${SIDEBAR_COOKIE}=false;`)).toBe(true);
        expect(c).toContain("path=/");
        expect(c).toContain("max-age=31536000");
    });
});
