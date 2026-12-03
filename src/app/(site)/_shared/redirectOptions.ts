'use client';
import { EdgeProxy } from "@/libs/edgeProxy";
import { buildRedirectHost, readRedirectTree, type ReadRedirect, type RedirectOptions } from "@/libs/quickRedirect";
import { HttpHostMeta } from "@/types/types";

// The Redirect options live in src/libs/quickRedirect.ts (shared with Sync's type detection). The form
// saves through the Redirect generator (that sets the host's type), then saves the full server here.
export * from "@/libs/quickRedirect";

/** Rewrites a host the Redirect generator has just saved with the full options. Saves only if needed. */
export async function applyRedirectOptions(name: string, meta: HttpHostMeta, options: RedirectOptions): Promise<HttpHostMeta> {
    const current = await EdgeProxy.GetHttpHostAsync(name);
    const updated = buildRedirectHost(options);
    if (JSON.stringify(updated) === JSON.stringify(current)) return meta;
    return EdgeProxy.SaveHttpHostAsync(name, updated);
}

/** Reads the options back from a saved redirect host. Returns null when it has no `return` line. */
export async function readRedirectOptions(name: string): Promise<ReadRedirect | null> {
    return readRedirectTree(await EdgeProxy.GetHttpHostAsync(name));
}
