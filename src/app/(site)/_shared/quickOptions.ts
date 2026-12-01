'use client';
import { EdgeProxy } from "@/libs/edgeProxy";
import { HttpHost, HttpHostMeta } from "@/types/types";

// Options the quick-form generators in src/libs can't produce yet (protected folder). The form
// saves through the generator first, then this adjusts the tree and saves it once more through
// SaveHttpHostAsync. That keeps the host's type and quickSetup; on edit the options are read back
// from the saved tree, and Sync reads the lines back from nginx like any other directive.
//
//   httpsRedirect   with an SSL cert: keep (true) or drop (false) the generated `listen 80` server
//                   that 301s to https. Drop it when a catch-all already redirects every name.
//   websocket       proxied locations get `proxy_http_version 1.1` + Upgrade/Connection headers.
//   accessRole set  proxied locations get `X-Remote-User $remote_user`, plus `Authorization ""`
//                   unless sendAuthHeader (basic-auth password stays away from the app).

export interface QuickOptions {
    ssl: string | null;
    httpsRedirect: boolean;
    websocket: boolean;
    accessRole: string | null;
    sendAuthHeader: boolean;
}

export interface QuickOptionFlags {
    httpsRedirect: boolean;
    websocket: boolean;
    sendAuthHeader: boolean;
}

export const DEFAULT_QUICK_FLAGS: QuickOptionFlags = { httpsRedirect: true, websocket: false, sendAuthHeader: false };

type Node = unknown[];

const USER_HEADER = 'X-Remote-User';
const EMPTY_VALUE = '""';
const WEBSOCKET_LINES: Node[] = [
    ["proxy_http_version", "1.1"],
    ["proxy_set_header", "Upgrade", "$http_upgrade"],
    ["proxy_set_header", "Connection", '"upgrade"'],
];

function isNode(value: unknown): value is Node {
    return Array.isArray(value) && typeof value[0] === 'string';
}

function unquote(value: unknown): string {
    return typeof value === 'string' ? value.replace(/^(["'])(.*)\1$/, '$2') : String(value);
}

function isHeader(node: Node, header: string): boolean {
    return node[0] === 'proxy_set_header'
        && typeof node[1] === 'string' && node[1].toLowerCase() === header.toLowerCase();
}

function isWebsocketLine(node: Node): boolean {
    return node[0] === 'proxy_http_version' || isHeader(node, 'Upgrade') || isHeader(node, 'Connection');
}

function childList(node: Node): Node[] | null {
    const last = node[node.length - 1];
    return Array.isArray(last) && last.every(isNode) ? last as Node[] : null;
}

function withChildren(node: Node, children: Node[]): Node {
    return [...node.slice(0, -1), children];
}

function isProxyLocation(node: Node): boolean {
    return node[0] === 'location' && (childList(node) ?? []).some(c => c[0] === 'proxy_pass');
}

/** The generated companion server: `listen 80; server_name …; return 301 https://…;` */
function isHttpsRedirectServer(node: Node): boolean {
    const children = childList(node) ?? [];
    return node[0] === 'server'
        && children.some(c => c[0] === 'listen' && String(c[1]) === '80')
        && children.some(c => c[0] === 'return' && /^301\s+https:\/\//.test(unquote(c[1])));
}

function proxyLocationLines(options: QuickOptions): Node[] {
    const websocket = options.websocket ? WEBSOCKET_LINES : [];
    if (!options.accessRole) return websocket;
    const userLine: Node = ["proxy_set_header", USER_HEADER, "$remote_user"];
    const authLines: Node[] = options.sendAuthHeader ? [userLine] : [["proxy_set_header", "Authorization", EMPTY_VALUE], userLine];
    return [...websocket, ...authLines];
}

// Returns a copy of the tree where every proxied location carries exactly the managed lines
// (earlier websocket / Authorization / X-Remote-User lines are replaced, so saving twice is safe).
function applyLocationLines(nodes: Node[], lines: Node[], shouldManageAuth: boolean): Node[] {
    return nodes.map(node => {
        const children = childList(node);
        if (!children) return node;
        const updated = applyLocationLines(children, lines, shouldManageAuth);
        if (!isProxyLocation(node)) return withChildren(node, updated);
        const kept = updated.filter(c => !isWebsocketLine(c)
            && !(shouldManageAuth && (isHeader(c, 'Authorization') || isHeader(c, USER_HEADER))));
        return withChildren(node, [...kept, ...lines]);
    });
}

function dropHttpsRedirectServer(nodes: Node[]): Node[] {
    const servers = nodes.filter(n => n[0] === 'server');
    if (servers.length < 2) return nodes; // never drop the only server
    return nodes.filter(n => !isHttpsRedirectServer(n));
}

function findAll(nodes: Node[], predicate: (n: Node) => boolean): Node[] {
    return nodes.flatMap(node => [...(predicate(node) ? [node] : []), ...findAll(childList(node) ?? [], predicate)]);
}

/** Applies the options to a host the quick-form generator has just saved. Saves only if something changes. */
export async function applyQuickOptions(name: string, meta: HttpHostMeta, options: QuickOptions): Promise<HttpHostMeta> {
    const host = await EdgeProxy.GetHttpHostAsync(name) as unknown as Node[];
    const withRedirect = options.ssl && !options.httpsRedirect ? dropHttpsRedirectServer(host) : host;
    const updated = applyLocationLines(withRedirect, proxyLocationLines(options), !!options.accessRole);
    if (JSON.stringify(updated) === JSON.stringify(host)) return meta;
    return EdgeProxy.SaveHttpHostAsync(name, updated as unknown as HttpHost);
}

/** Reads the options back from a saved host (for the edit form). */
export async function readQuickOptions(name: string): Promise<QuickOptionFlags> {
    const host = await EdgeProxy.GetHttpHostAsync(name) as unknown as Node[];
    const headers = findAll(host, n => n[0] === 'proxy_set_header');
    const hasSsl = findAll(host, n => n[0] === 'ssl_certificate').length > 0;
    return {
        httpsRedirect: !hasSsl || host.some(isHttpsRedirectServer),
        websocket: headers.some(h => isHeader(h, 'Upgrade')),
        sendAuthHeader: !headers.some(h => isHeader(h, 'Authorization') && unquote(h[2]) === ''),
    };
}
