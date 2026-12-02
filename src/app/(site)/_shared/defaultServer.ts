'use client';
import { EdgeProxy } from "@/libs/edgeProxy";

// `listen … default_server` helpers shared by the quick forms and the host lists.
// nginx allows one default server per address:port pair (`listen 443` and `listen 127.0.0.1:443`
// are separate pairs), and refuses to start when two servers claim the same pair.

type Node = unknown[];

const DEFAULT_FLAG = 'default_server';

function childList(node: Node): Node[] {
    const last = node[node.length - 1];
    return Array.isArray(last) ? last as Node[] : [];
}

/** "443" / 443 → "*:443"; "0.0.0.0:80" → "*:80"; "127.0.0.1:50014" and "[::]:443" stay as written. */
export function listenPair(value: unknown): string {
    const text = String(value);
    if (/^\d+$/.test(text)) return `*:${text}`;
    if (text.startsWith('0.0.0.0:')) return `*:${text.slice('0.0.0.0:'.length)}`;
    if (text.includes(':')) return text;
    return `${text}:80`;
}

/** Short label for a pair: "*:443" → ":443". */
export function pairLabel(pair: string): string {
    return pair.startsWith('*:') ? pair.slice(1) : pair;
}

export function isDefaultListen(node: Node): boolean {
    return node[0] === 'listen' && node.slice(2).includes(DEFAULT_FLAG);
}

/** Returns the listen line with default_server set or cleared (other flags kept in order). */
export function withDefaultFlag(node: Node, isDefault: boolean): Node {
    if (node[0] !== 'listen') return node;
    const [, address, ...rest] = node;
    const flags = rest.filter(v => v !== '' && v !== DEFAULT_FLAG);
    if (!isDefault && flags.length === 0) return ['listen', address];
    return ['listen', address, isDefault ? DEFAULT_FLAG : '', ...flags];
}

/** Address:port pairs a host's tree marks as default. */
export function defaultPairs(host: Node[]): string[] {
    return host
        .filter(n => n[0] === 'server')
        .flatMap(server => childList(server).filter(isDefaultListen).map(l => listenPair(l[1])));
}

/** Pairs the form's host will listen on: 443 with SSL, 80 without (and 80 too when `alsoHttp`). */
export function quickListenPairs(hasSsl: boolean, alsoHttp = false): string[] {
    if (!hasSsl) return ['*:80'];
    return alsoHttp ? ['*:443', '*:80'] : ['*:443'];
}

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
