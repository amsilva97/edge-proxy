'use client';
import { EdgeProxy } from "@/libs/edgeProxy";
import { HttpHost, HttpHostMeta } from "@/types/types";

// With basic auth, the browser sends "Authorization: Basic base64(user:password)" on every
// request, and nginx forwards it to the backend unchanged unless told otherwise. For hosts with
// an access role, every proxied location gets:
//   X-Remote-User: <logged-in user>       always (set by nginx, so a client can't fake it)
//   Authorization: ""                     unless "Send Auth Header" is on (default: off)
//
// The quick-form generators in src/libs can't do this (protected folder), so the lines are added
// after the generator has saved the host, through SaveHttpHostAsync. That keeps the host's type
// and quickSetup, and Sync reads them back from nginx like any other directive.

const USER_HEADER = 'X-Remote-User';
const EMPTY_VALUE = '""';

type Node = unknown[];

function isNode(value: unknown): value is Node {
    return Array.isArray(value) && typeof value[0] === 'string';
}

function isHeader(node: Node, header: string): boolean {
    return node[0] === 'proxy_set_header'
        && typeof node[1] === 'string' && node[1].toLowerCase() === header.toLowerCase();
}

function childList(node: Node): Node[] | null {
    const last = node[node.length - 1];
    return Array.isArray(last) && last.every(isNode) ? last as Node[] : null;
}

function withChildren(node: Node, children: Node[]): Node {
    return [...node.slice(0, -1), children];
}

function headerLinesFor(sendAuthHeader: boolean): Node[] {
    const userLine: Node = ["proxy_set_header", USER_HEADER, "$remote_user"];
    return sendAuthHeader ? [userLine] : [["proxy_set_header", "Authorization", EMPTY_VALUE], userLine];
}

// Returns a copy of the tree where every location that has proxy_pass carries exactly the given
// header lines (any earlier Authorization / X-Remote-User lines are replaced).
function applyHeaderLines(nodes: Node[], lines: Node[]): Node[] {
    return nodes.map(node => {
        const children = childList(node);
        if (!children) return node;
        const updated = applyHeaderLines(children, lines);
        const isProxyLocation = node[0] === 'location' && updated.some(c => c[0] === 'proxy_pass');
        if (!isProxyLocation) return withChildren(node, updated);
        const kept = updated.filter(c => !isHeader(c, 'Authorization') && !isHeader(c, USER_HEADER));
        return withChildren(node, [...kept, ...lines]);
    });
}

function findHeaders(nodes: Node[]): Node[] {
    return nodes.flatMap(node => [
        ...(node[0] === 'proxy_set_header' ? [node] : []),
        ...findHeaders(childList(node) ?? []),
    ]);
}

/**
 * Adds the login headers to a host the quick-form generator has just saved.
 * Without an access role there is no basic-auth login, so the host is left as generated
 * (clearing Authorization there would break apps that send their own).
 */
export async function applyAuthHeaders(
    name: string, meta: HttpHostMeta, accessRole: string | null, sendAuthHeader: boolean
): Promise<HttpHostMeta> {
    if (!accessRole) return meta;
    const host = await EdgeProxy.GetHttpHostAsync(name);
    const updated = applyHeaderLines(host as unknown as Node[], headerLinesFor(sendAuthHeader));
    return EdgeProxy.SaveHttpHostAsync(name, updated as unknown as HttpHost);
}

/** True when the saved host forwards the browser's Authorization header. */
export async function isSendingAuthHeader(name: string): Promise<boolean> {
    const headers = findHeaders(await EdgeProxy.GetHttpHostAsync(name) as unknown as Node[]);
    return !headers.some(h => isHeader(h, 'Authorization') && h[2] === EMPTY_VALUE);
}
