import { describe, it, expect } from "vitest";
import { HttpProxyType } from "@/types/types";
import { hostHref } from "./hostRoutes";

describe("hostHref", () => {
    it("opens Advanced hosts in their editor", () => {
        expect(hostHref(HttpProxyType.Advanced, "git-lab")).toBe("/http-hosts/git-lab");
    });
    it("treats a missing type as Advanced", () => {
        expect(hostHref(undefined, "home")).toBe("/http-hosts/home");
    });
    it("opens quick types on their list page with the edit dialog", () => {
        expect(hostHref(HttpProxyType.Proxy, "jf")).toBe("/http-proxies?edit=jf");
        expect(hostHref(HttpProxyType.Loadbalancer, "lb")).toBe("/http-loadbalancer?edit=lb");
        expect(hostHref(HttpProxyType.Redirect, "old")).toBe("/http-redirects?edit=old");
        expect(hostHref(HttpProxyType.Static, "site")).toBe("/http-static?edit=site");
    });
    it("encodes the name", () => {
        expect(hostHref(HttpProxyType.Proxy, "a b")).toBe("/http-proxies?edit=a%20b");
    });
});
