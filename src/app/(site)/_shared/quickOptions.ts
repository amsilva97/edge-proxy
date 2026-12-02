'use client';
import { EdgeProxy } from "@/libs/edgeProxy";
import { applyQuickTransform, readQuickFlags, type QuickOptionFlags, type QuickOptions } from "@/libs/quickOptions";
import { HttpHostMeta } from "@/types/types";

// The quick options live in src/libs/quickOptions.ts (shared with Sync's type detection). The form
// saves through the generator first, then applies the options and saves once more if they change.
export * from "@/libs/quickOptions";

/** Applies the options to a host the quick-form generator has just saved. Saves only if something changes. */
export async function applyQuickOptions(name: string, meta: HttpHostMeta, options: QuickOptions): Promise<HttpHostMeta> {
    const host = await EdgeProxy.GetHttpHostAsync(name);
    const updated = applyQuickTransform(host, options);
    if (JSON.stringify(updated) === JSON.stringify(host)) return meta;
    return EdgeProxy.SaveHttpHostAsync(name, updated);
}

/** Reads the options back from a saved host (for the edit form). */
export async function readQuickOptions(name: string): Promise<QuickOptionFlags> {
    return readQuickFlags(await EdgeProxy.GetHttpHostAsync(name));
}
