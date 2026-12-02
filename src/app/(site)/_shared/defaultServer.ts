'use client';
import { EdgeProxy } from "@/libs/edgeProxy";
import { defaultPairs, pairLabel, type ConfigNode } from "@/libs/quickListen";

// Default-server checks for the quick forms and host lists. The pure listen helpers live in
// src/libs/quickListen.ts (shared with the quick builders and Sync's type detection).
export * from "@/libs/quickListen";

type Node = ConfigNode;

export interface DefaultConflict {
    host: string;
    pair: string;
}

/** Finds an enabled host (other than `selfName`) that is already the default on one of `pairs`. */
export async function findDefaultConflict(selfName: string, pairs: string[]): Promise<DefaultConflict | null> {
    const metas = await EdgeProxy.GetHttpHostMetaListAsync();
    for (const meta of metas) {
        if (meta.label === selfName || !meta.isEnabled) continue;
        const host = await EdgeProxy.GetHttpHostAsync(meta.label) as unknown as Node[];
        const pair = defaultPairs(Array.isArray(host) ? host : []).find(p => pairs.includes(p));
        if (pair) return { host: meta.label, pair };
    }
    return null;
}

export function conflictMessage(conflict: DefaultConflict): string {
    return `'${conflict.host}' is already the default server on ${pairLabel(conflict.pair)}. Turn it off there first.`;
}

type DefaultsSetter = (update: (prev: Record<string, string[]>) => Record<string, string[]>) => void;

/** Fills a label → default pairs map for a host list (one read per host, results arrive as they load). */
export function loadDefaultPairs(labels: string[], setDefaults: DefaultsSetter): void {
    labels.forEach(label => EdgeProxy.GetHttpHostAsync(label)
        .then(host => setDefaults(prev => ({ ...prev, [label]: defaultPairs(Array.isArray(host) ? host as unknown as Node[] : []) })))
        .catch(() => setDefaults(prev => ({ ...prev, [label]: [] }))));
}
