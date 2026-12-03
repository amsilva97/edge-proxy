import { HttpHost, HttpProxyType } from '@/types/types';
import { UPSTREAM_NAME, buildLoadbalancerBase, buildProxyBase, buildStaticBase, stripScheme } from './quickBuilders';
import { type ConfigNode } from './quickListen';
import { applyQuickTransform, childList, mainServerChildren, readQuickFlags, staticFlags, unquote } from './quickOptions';
import { buildRedirectHost, readRedirectTree } from './quickRedirect';

// Works out which quick form would produce a host's config. Each type reads its options back from
// the tree, rebuilds the host from those options, and matches when the rebuilt config does the
// same thing as the real one. Line order inside a block is ignored except where nginx cares
// (allow/deny, rewrite-module lines, includes, regex locations). Anything else stays Advanced.

export interface DetectedHost {
    type: HttpProxyType;
    quickSetup: Record<string, string | null>;
}

type Node = ConfigNode;

/** Lines whose order changes what nginx does. */
/** `include` is ordered too: snippets run in the order they are listed. */
const ORDERED_DIRECTIVES = new Set(['allow', 'deny', 'rewrite', 'return', 'if', 'set', 'break', 'include']);
const REGEX_LOCATION = /^~\*?$/;

function children(node: Node): Node[] | null {
    const last = node[node.length - 1];
    return Array.isArray(last) && last.every(Array.isArray) ? last as Node[] : null;
}

function headValues(node: Node): string[] {
    const values = children(node) ? node.slice(1, -1) : node.slice(1);
    return values.map(unquote).filter(v => v !== '');
}

function isOrdered(node: Node): boolean {
    return ORDERED_DIRECTIVES.has(String(node[0]))
        || (node[0] === 'location' && REGEX_LOCATION.test(headValues(node)[0] ?? ''));
}

function canonicalList(nodes: Node[]): string {
    const lines = nodes.map(n => ({ text: canonical(n), isOrdered: isOrdered(n) }));
    const free = lines.filter(l => !l.isOrdered).map(l => l.text).sort();
    const ordered = lines.filter(l => l.isOrdered).map(l => l.text);
    return JSON.stringify([free, ordered]);
}

/** A node as text, with values unquoted and split the same way however they were stored. */
function canonical(node: Node): string {
    const head = [String(node[0]), headValues(node).join(' ')];
    const kids = children(node);
    return JSON.stringify(kids ? [...head, canonicalList(kids)] : head);
}

/** True when both configs hold the same lines, ignoring order where nginx ignores it. */
export function isSameConfig(a: HttpHost, b: HttpHost): boolean {
    return canonicalList(a as unknown as Node[]) === canonicalList(b as unknown as Node[]);
}

/** An app name (ssl, role or snippet), not a path outside the app's folders. */
function isAppName(value: unknown): value is string {
    return typeof value === 'string' && value !== '' && !value.includes('/');
}

interface CommonFields {
    source: string;
    ssl: string | null;
    accessRole: string | null;
}

/** `serverOf` picks the server to read: the main one, or for a redirect its only server. */
function commonFields(host: Node[], serverOf: (host: Node[]) => Node[] = mainServerChildren): CommonFields | null {
    const main = serverOf(host);
    const names = main.find(c => c[0] === 'server_name');
    if (!names) return null;
    const cert = main.find(c => c[0] === 'ssl_certificate')?.[1];
    const key = main.find(c => c[0] === 'ssl_certificate_key')?.[1];
    const role = main.find(c => c[0] === 'auth_basic_user_file')?.[1];
    if (cert !== undefined && (!isAppName(cert) || cert !== key)) return null;
    if (role !== undefined && !isAppName(role)) return null;
    return { source: headValues(names).join(' '), ssl: cert ?? null, accessRole: role ?? null };
}

function rootLocation(host: Node[]): Node[] | null {
    const location = mainServerChildren(host).find(c => c[0] === 'location' && headValues(c).join(' ') === '/');
    return location ? childList(location) : null;
}

function detectRedirect(httpHost: HttpHost): DetectedHost | null {
    const host = httpHost as unknown as Node[];
    const read = readRedirectTree(httpHost);
    // a redirect to https:// with `listen 80` looks like the HTTPS companion server, so read its only server
    const common = commonFields(host, h => childList(h.find(n => n[0] === 'server') ?? []) ?? []);
    if (!read || !common || (read.ssl !== null && !isAppName(read.ssl))) return null;
    const rebuilt = buildRedirectHost({ ...read, source: common.source, destination: read.destination, ssl: read.ssl });
    if (!isSameConfig(rebuilt, httpHost)) return null;
    return {
        type: HttpProxyType.Redirect,
        quickSetup: { source: common.source, destination: read.destination, isPermanent: String(read.isPermanent) },
    };
}

function detectStatic(httpHost: HttpHost): DetectedHost | null {
    const host = httpHost as unknown as Node[];
    const common = commonFields(host);
    const root = mainServerChildren(host).find(c => c[0] === 'root');
    const tryFiles = rootLocation(host)?.find(c => c[0] === 'try_files');
    if (!common || !root || !tryFiles) return null;
    const pathToFile = headValues(root).join(' ');
    const isSpa = headValues(tryFiles).at(-1) === '/index.html';
    const options = { ...staticFlags(readQuickFlags(httpHost)), ssl: common.ssl, accessRole: common.accessRole };
    const rebuilt = applyQuickTransform(buildStaticBase(common.source, pathToFile, isSpa, common.ssl, common.accessRole), options);
    if (!isSameConfig(rebuilt, httpHost)) return null;
    return {
        type: HttpProxyType.Static,
        quickSetup: { source: common.source, pathToFile, isSpa: String(isSpa), ssl: common.ssl, accessRole: common.accessRole },
    };
}

function detectProxy(httpHost: HttpHost): DetectedHost | null {
    const host = httpHost as unknown as Node[];
    const common = commonFields(host);
    const pass = rootLocation(host)?.find(c => c[0] === 'proxy_pass');
    if (!common || !pass || host.some(n => n[0] === 'upstream')) return null;
    const destination = stripScheme(headValues(pass).join(' '));
    const options = { ...readQuickFlags(httpHost), ssl: common.ssl, accessRole: common.accessRole };
    const rebuilt = applyQuickTransform(buildProxyBase(common.source, destination, common.ssl, common.accessRole), options);
    if (!isSameConfig(rebuilt, httpHost)) return null;
    return {
        type: HttpProxyType.Proxy,
        quickSetup: { source: common.source, destination, ssl: common.ssl, accessRole: common.accessRole },
    };
}

function detectLoadbalancer(httpHost: HttpHost): DetectedHost | null {
    const host = httpHost as unknown as Node[];
    const common = commonFields(host);
    const upstream = host.find(n => n[0] === 'upstream' && headValues(n).join(' ') === UPSTREAM_NAME);
    if (!common || !upstream) return null;
    const servers = (childList(upstream) ?? []).filter(c => c[0] === 'server').map(c => headValues(c).join(' '));
    if (servers.length === 0) return null;
    const options = { ...readQuickFlags(httpHost), ssl: common.ssl, accessRole: common.accessRole };
    const rebuilt = applyQuickTransform(buildLoadbalancerBase(common.source, servers, common.ssl, common.accessRole), options);
    if (!isSameConfig(rebuilt, httpHost)) return null;
    return {
        type: HttpProxyType.Loadbalancer,
        quickSetup: { source: common.source, servers: servers.join(','), ssl: common.ssl, accessRole: common.accessRole },
    };
}

const DETECTORS = [detectRedirect, detectStatic, detectProxy, detectLoadbalancer];

/** The quick type that reproduces the host exactly, or null (Advanced). */
export function detectQuickHost(host: HttpHost): DetectedHost | null {
    for (const detect of DETECTORS) {
        try {
            const found = detect(host);
            if (found) return found;
        } catch {
            // a shape the reader doesn't expect is simply not that type
        }
    }
    return null;
}
