// `listen … default_server` helpers shared by the quick builders, Sync's type detection and the UI.
// nginx allows one default server per address:port pair (`listen 443` and `listen 127.0.0.1:443`
// are separate pairs), and refuses to start when two servers claim the same pair.

export type ConfigNode = unknown[];

const DEFAULT_FLAG = 'default_server';

function childList(node: ConfigNode): ConfigNode[] {
    const last = node[node.length - 1];
    return Array.isArray(last) ? last as ConfigNode[] : [];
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

export function isDefaultListen(node: ConfigNode): boolean {
    return node[0] === 'listen' && node.slice(2).includes(DEFAULT_FLAG);
}

/** Returns the listen line with default_server set or cleared (other flags kept in order). */
export function withDefaultFlag(node: ConfigNode, isDefault: boolean): ConfigNode {
    if (node[0] !== 'listen') return node;
    const [, address, ...rest] = node;
    const flags = rest.filter(v => v !== '' && v !== DEFAULT_FLAG);
    if (!isDefault && flags.length === 0) return ['listen', address];
    return ['listen', address, isDefault ? DEFAULT_FLAG : '', ...flags];
}

/** Address:port pairs a host's tree marks as default. */
export function defaultPairs(host: ConfigNode[]): string[] {
    return host
        .filter(n => n[0] === 'server')
        .flatMap(server => childList(server).filter(isDefaultListen).map(l => listenPair(l[1])));
}

/** Pairs a quick host will listen on: 443 with SSL, 80 without (and 80 too when `alsoHttp`). */
export function quickListenPairs(hasSsl: boolean, alsoHttp = false): string[] {
    if (!hasSsl) return ['*:80'];
    return alsoHttp ? ['*:443', '*:80'] : ['*:443'];
}
