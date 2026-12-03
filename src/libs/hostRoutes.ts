import { HttpProxyType } from "@/types/types";

/** Query parameter a quick-type list page reads to open a host's edit dialog on load */
export const EDIT_HOST_PARAM = "edit";

const QUICK_LIST_PATHS: Record<Exclude<HttpProxyType, HttpProxyType.Advanced>, string> = {
    [HttpProxyType.Proxy]: "/http-proxies",
    [HttpProxyType.Loadbalancer]: "/http-loadbalancer",
    [HttpProxyType.Redirect]: "/http-redirects",
    [HttpProxyType.Static]: "/http-static",
};

/** Where a host is edited: its Advanced editor page, or its quick-type list with the edit dialog open. */
export function hostHref(type: HttpProxyType | undefined, name: string): string {
    const encoded = encodeURIComponent(name);
    if (type === undefined || type === HttpProxyType.Advanced) return `/http-hosts/${encoded}`;
    return `${QUICK_LIST_PATHS[type]}?${EDIT_HOST_PARAM}=${encoded}`;
}
