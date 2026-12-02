import type { HttpHost } from '@/types/types';
import { type ConfigNode, isDefaultListen, withDefaultFlag } from './quickListen';

// Options on top of the quick generators' base trees (see quickBuilders.ts). The quick forms apply
// them before saving, and Sync applies them to rebuild a host when it detects the host's type.
//
//   httpsRedirect   with an SSL cert: keep (true) or drop (false) the generated `listen 80` server
//                   that 301s to https. Drop it when a catch-all already redirects every name.
//   (always)        proxied locations get `X-Forwarded-Host $host` (the address the visitor typed).
//   websocket       proxied locations get `proxy_http_version 1.1` + Upgrade/Connection headers.
//   readTimeout     proxied locations get `proxy_read_timeout <value>` unless blank (nginx: 60s).
//   uploadTimeout   `client_body_timeout` (server) + `proxy_send_timeout` (locations), unless blank (60s).
//   maxUploadSize   `client_max_body_size <value>` in the main server, unless blank (nginx: 1m). 0 = no limit.
//   streamUploads   proxied locations get `proxy_request_buffering off`.
//   streaming       proxied locations get `proxy_buffering off` (replies passed through as they arrive).
//   noIndex         `add_header X-Robots-Tag "noindex, nofollow" always` in the main server.
//   hsts            with an SSL cert: `add_header Strict-Transport-Security "max-age=31536000" always`.
//   allowedNetworks `allow <each>; deny all;` in the main server, unless blank.
//   backendHttps    proxied locations use `proxy_pass https://…` + `proxy_ssl_server_name on`.
//   compression     gzip for text replies, including requests that came through a proxy (Cloudflare).
//   accessRole set  proxied locations get `X-Remote-User $remote_user`, plus `Authorization ""`
//                   unless sendAuthHeader (basic-auth password stays away from the app).
//   tls             with an SSL cert: `ssl_protocols <tls>` unless it is "default" (nginx's own default)
//   largeHeaders    proxy_buffer_size / proxy_buffers / proxy_busy_buffers_size for big cookies/tokens
//   snippets        `include <snippet>` in the main server, before its locations
//   defaultServer   `default_server` on the main server's listen lines

export interface QuickOptions {
    ssl: string | null;
    httpsRedirect: boolean;
    websocket: boolean;
    accessRole: string | null;
    sendAuthHeader: boolean;
    tls: string;
    largeHeaders: boolean;
    snippets: string[];
    defaultServer: boolean;
    readTimeout: string;
    uploadTimeout: string;
    maxUploadSize: string;
    streamUploads: boolean;
    streaming: boolean;
    noIndex: boolean;
    hsts: boolean;
    allowedNetworks: string;
    backendHttps: boolean;
    compression: boolean;
}

export type QuickOptionFlags = Omit<QuickOptions, 'ssl' | 'accessRole'>;

export const DEFAULT_TLS = 'default';

export const DEFAULT_QUICK_FLAGS: QuickOptionFlags = {
    httpsRedirect: true, websocket: false, sendAuthHeader: false, tls: DEFAULT_TLS, largeHeaders: false, snippets: [], defaultServer: false, readTimeout: '',
    uploadTimeout: '', maxUploadSize: '', streamUploads: false, streaming: false, noIndex: false,
    hsts: false, allowedNetworks: '', backendHttps: false, compression: false,
};

/** The values nginx accepts for ssl_protocols, in the order the directive lists them. */
export const TLS_VERSIONS = ['SSLv2', 'SSLv3', 'TLSv1', 'TLSv1.1', 'TLSv1.2', 'TLSv1.3'] as const;

export interface ParsedTimeout {
    value: string | null;
    error: string | null;
}

/** Validates an nginx time such as 600s, 10m or 1h. Blank means "use nginx's default". */
export function parseTimeout(value: string): ParsedTimeout {
    const trimmed = value.trim();
    if (!trimmed) return { value: null, error: null };
    if (!/^\d+(ms|s|m|h|d)?$/.test(trimmed)) return { value: null, error: 'Use a number with an optional unit, e.g. 600s, 10m or 1h.' };
    return { value: trimmed, error: null };
}

const SECONDS_PER_UNIT: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

/** "600s" / "10m" / "1h" / "90" → seconds (ms rounds up to a whole second). */
export function timeoutSeconds(value: string): number {
    const match = value.trim().match(/^(\d+)(ms|s|m|h|d)?$/);
    if (!match) return 0;
    const amount = Number(match[1]);
    if (match[2] === 'ms') return Math.ceil(amount / 1000);
    return amount * (SECONDS_PER_UNIT[match[2] ?? 's'] ?? 1);
}

export interface ParsedSize {
    value: string | null;
    error: string | null;
}

/** Validates an nginx size such as 0, 2m or 1g. Blank means "use nginx's default" (1m). */
export function parseSize(value: string): ParsedSize {
    const trimmed = value.trim();
    if (!trimmed) return { value: null, error: null };
    if (!/^\d+[kKmMgG]?$/.test(trimmed)) return { value: null, error: 'Use a number with an optional unit, e.g. 50m or 2g. 0 means no limit.' };
    return { value: trimmed, error: null };
}

export interface ParsedNetworks {
    networks: string[];
    error: string | null;
}

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}(\/(\d|[12]\d|3[0-2]))?$/;
const IPV6 = /^[0-9a-fA-F:]*:[0-9a-fA-F:.]*(\/(\d|[1-9]\d|1[01]\d|12[0-8]))?$/;

/** Splits the Allowed networks field (commas, spaces or new lines) and checks each address or range. */
export function parseNetworks(value: string): ParsedNetworks {
    const tokens = value.split(/[\s,]+/).filter(Boolean);
    const bad = tokens.filter(t => !(IPV4.test(t) && t.split('/')[0].split('.').every(n => Number(n) <= 255)) && !IPV6.test(t));
    if (bad.length) return { networks: [], error: `Not an address or range: ${bad.join(', ')}. Use e.g. 10.0.0.0/8 or 192.168.1.20.` };
    return { networks: [...new Set(tokens)], error: null };
}

export interface ParsedTls {
    versions: string[];
    error: string | null;
}

/** Splits the TLS field into versions. "default" or blank means no ssl_protocols line. */
export function parseTls(value: string): ParsedTls {
    const trimmed = value.trim();
    if (!trimmed || trimmed.toLowerCase() === DEFAULT_TLS) return { versions: [], error: null };
    const tokens = trimmed.split(/[\s,]+/).filter(Boolean);
    const unknown = tokens.filter(t => !(TLS_VERSIONS as readonly string[]).includes(t));
    if (unknown.length) return { versions: [], error: `Unknown: ${unknown.join(', ')}. Use ${TLS_VERSIONS.join(', ')} or "default".` };
    return { versions: TLS_VERSIONS.filter(v => tokens.includes(v)), error: null };
}

type Node = ConfigNode;

const LARGE_HEADER_LINES: Node[] = [
    ["proxy_buffer_size", "128k"],
    ["proxy_buffers", 4, "256k"],
    ["proxy_busy_buffers_size", "256k"],
];
const LARGE_HEADER_KEYS = LARGE_HEADER_LINES.map(l => l[0]);

const USER_HEADER = 'X-Remote-User';
const HOST_HEADER = 'X-Forwarded-Host';
const HOST_LINE: Node = ["proxy_set_header", HOST_HEADER, "$host"];
const ROBOTS_HEADER = 'X-Robots-Tag';
const NO_INDEX_LINE: Node = ["add_header", ROBOTS_HEADER, "noindex, nofollow", "always"];
const HSTS_HEADER = 'Strict-Transport-Security';
const HSTS_LINE: Node = ["add_header", HSTS_HEADER, "max-age=31536000", "always"];
const GZIP_TYPES = ['text/plain', 'text/css', 'text/xml', 'application/json', 'application/javascript', 'application/xml', 'image/svg+xml'];
const COMPRESSION_LINES: Node[] = [
    ["gzip", "on"],
    ["gzip_types", ...GZIP_TYPES],
    ["gzip_proxied", "any"],
    ["gzip_vary", "on"],
];
const COMPRESSION_KEYS = COMPRESSION_LINES.map(l => l[0] as string);
const EMPTY_VALUE = '""';
const WEBSOCKET_LINES: Node[] = [
    ["proxy_http_version", "1.1"],
    ["proxy_set_header", "Upgrade", "$http_upgrade"],
    // stored unquoted: the nginx builder adds quotes itself (a quoted value would be sent as "upgrade" with quotes)
    ["proxy_set_header", "Connection", "upgrade"],
];

function isNode(value: unknown): value is Node {
    return Array.isArray(value) && typeof value[0] === 'string';
}

export function unquote(value: unknown): string {
    return typeof value === 'string' ? value.replace(/^(["'])(.*)\1$/, '$2') : String(value);
}

function isHeader(node: Node, header: string): boolean {
    return node[0] === 'proxy_set_header'
        && typeof node[1] === 'string' && node[1].toLowerCase() === header.toLowerCase();
}

function isWebsocketLine(node: Node): boolean {
    return node[0] === 'proxy_http_version' || isHeader(node, 'Upgrade') || isHeader(node, 'Connection');
}

/** Lines in a proxied location that the form always rewrites (auth lines are handled separately). */
function isManagedLocationLine(node: Node): boolean {
    return isWebsocketLine(node) || isHeader(node, HOST_HEADER)
        || ['proxy_read_timeout', 'proxy_send_timeout', 'proxy_request_buffering', 'proxy_buffering', 'proxy_ssl_server_name'].includes(node[0] as string);
}

export function childList(node: Node): Node[] | null {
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
export function isHttpsRedirectServer(node: Node): boolean {
    const children = childList(node) ?? [];
    return node[0] === 'server'
        && children.some(c => c[0] === 'listen' && String(c[1]) === '80')
        && children.some(c => c[0] === 'return' && /^301\s+https:\/\//.test(c.slice(1).map(unquote).filter(Boolean).join(' ')));
}

function proxyLocationLines(options: QuickOptions): Node[] {
    const timeout = parseTimeout(options.readTimeout).value;
    const uploadTimeout = parseTimeout(options.uploadTimeout).value;
    const websocket: Node[] = [
        HOST_LINE,
        ...(options.websocket ? WEBSOCKET_LINES : []),
        ...(options.streamUploads ? [["proxy_request_buffering", "off"]] : []),
        ...(options.streaming ? [["proxy_buffering", "off"]] : []),
        ...(timeout ? [["proxy_read_timeout", timeout]] : []),
        ...(uploadTimeout ? [["proxy_send_timeout", uploadTimeout]] : []),
        ...(options.backendHttps ? [["proxy_ssl_server_name", "on"]] : []),
    ];
    if (!options.accessRole) return websocket;
    const userLine: Node = ["proxy_set_header", USER_HEADER, "$remote_user"];
    const authLines: Node[] = options.sendAuthHeader ? [userLine] : [["proxy_set_header", "Authorization", EMPTY_VALUE], userLine];
    return [...websocket, ...authLines];
}

// Returns a copy of the tree where every proxied location carries exactly the managed lines
// (earlier websocket / Authorization / X-Remote-User lines are replaced, so saving twice is safe).
/** proxy_pass http://x ↔ https://x, depending on "Backend uses HTTPS". */
function withBackendScheme(node: Node, isHttps: boolean): Node {
    if (node[0] !== 'proxy_pass' || typeof node[1] !== 'string') return node;
    const target = node[1].replace(/^https?:\/\//, isHttps ? 'https://' : 'http://');
    return target === node[1] ? node : ['proxy_pass', target, ...node.slice(2)];
}

function applyLocationLines(nodes: Node[], lines: Node[], shouldManageAuth: boolean, isHttps: boolean): Node[] {
    return nodes.map(node => {
        const children = childList(node);
        if (!children) return node;
        const updated = applyLocationLines(children, lines, shouldManageAuth, isHttps);
        if (!isProxyLocation(node)) return withChildren(node, updated);
        const kept = updated.map(c => withBackendScheme(c, isHttps)).filter(c => !isManagedLocationLine(c)
            && !(shouldManageAuth && (isHeader(c, 'Authorization') || isHeader(c, USER_HEADER))));
        return withChildren(node, [...kept, ...lines]);
    });
}

function dropHttpsRedirectServer(nodes: Node[]): Node[] {
    const servers = nodes.filter(n => n[0] === 'server');
    if (servers.length < 2) return nodes; // never drop the only server
    return nodes.filter(n => !isHttpsRedirectServer(n));
}

function isSnippetInclude(node: Node): boolean {
    return node[0] === 'include' && typeof node[1] === 'string' && !node[1].startsWith('/');
}

function isAddHeader(node: Node, header: string): boolean {
    return node[0] === 'add_header' && String(node[1]).toLowerCase() === header.toLowerCase();
}

function isManagedServerLine(node: Node): boolean {
    return ['ssl_protocols', 'client_max_body_size', 'client_body_timeout', ...LARGE_HEADER_KEYS, ...COMPRESSION_KEYS].includes(node[0] as string)
        || isSnippetInclude(node)
        || node[0] === 'allow' || (node[0] === 'deny' && node[1] === 'all')
        || isAddHeader(node, ROBOTS_HEADER) || isAddHeader(node, HSTS_HEADER);
}

function serverLines(options: QuickOptions): Node[] {
    const versions = options.ssl ? parseTls(options.tls).versions : [];
    const maxUpload = parseSize(options.maxUploadSize).value;
    const uploadTimeout = parseTimeout(options.uploadTimeout).value;
    const networks = parseNetworks(options.allowedNetworks).networks;
    return [
        ...(versions.length ? [["ssl_protocols", ...versions]] : []),
        ...(options.largeHeaders ? LARGE_HEADER_LINES : []),
        ...(maxUpload ? [["client_max_body_size", maxUpload]] : []),
        // client_body_timeout is stored in seconds; the nginx builder appends the "s"
        ...(uploadTimeout ? [["client_body_timeout", timeoutSeconds(uploadTimeout)]] : []),
        ...(options.noIndex ? [NO_INDEX_LINE] : []),
        ...(options.ssl && options.hsts ? [HSTS_LINE] : []),
        ...(options.compression ? COMPRESSION_LINES : []),
        ...(networks.length ? [...networks.map(n => ["allow", n]), ["deny", "all"]] : []),
        ...options.snippets.map(name => ["include", name]),
    ];
}

// Every server except the HTTP->HTTPS companion gets exactly the managed lines, placed before its
// first location (earlier copies are replaced, so saving twice is safe).
function applyServerLines(nodes: Node[], lines: Node[], isDefault: boolean): Node[] {
    return nodes.map(node => {
        if (node[0] !== 'server' || isHttpsRedirectServer(node)) return node;
        const kept = (childList(node) ?? []).filter(c => !isManagedServerLine(c)).map(c => withDefaultFlag(c, isDefault));
        const firstLocation = kept.findIndex(c => c[0] === 'location');
        const at = firstLocation < 0 ? kept.length : firstLocation;
        return withChildren(node, [...kept.slice(0, at), ...lines, ...kept.slice(at)]);
    });
}

export function mainServerChildren(host: Node[]): Node[] {
    const server = host.find(n => n[0] === 'server' && !isHttpsRedirectServer(n));
    return server ? childList(server) ?? [] : [];
}

export function findAll(nodes: Node[], predicate: (n: Node) => boolean): Node[] {
    return nodes.flatMap(node => [...(predicate(node) ? [node] : []), ...findAll(childList(node) ?? [], predicate)]);
}

function readUploadTimeout(host: Node[], main: Node[]): string {
    const send = findAll(host, n => n[0] === 'proxy_send_timeout')[0];
    if (send) return String(send[1]);
    const body = main.find(c => c[0] === 'client_body_timeout');
    return body ? `${body[1]}s` : '';
}

/** Returns the host with the options applied (managed lines replaced, so applying twice is safe). */
export function applyQuickTransform(host: HttpHost, options: QuickOptions): HttpHost {
    const tree = host as unknown as Node[];
    const withRedirect = options.ssl && !options.httpsRedirect ? dropHttpsRedirectServer(tree) : tree;
    const withLocations = applyLocationLines(withRedirect, proxyLocationLines(options), !!options.accessRole, options.backendHttps);
    return applyServerLines(withLocations, serverLines(options), options.defaultServer) as unknown as HttpHost;
}

/** Reads the options back from a host's tree. */
export function readQuickFlags(httpHost: HttpHost): QuickOptionFlags {
    const host = httpHost as unknown as Node[];
    const headers = findAll(host, n => n[0] === 'proxy_set_header');
    const hasSsl = findAll(host, n => n[0] === 'ssl_certificate').length > 0;
    const main = mainServerChildren(host);
    const protocols = main.find(c => c[0] === 'ssl_protocols');
    return {
        httpsRedirect: !hasSsl || host.some(isHttpsRedirectServer),
        websocket: headers.some(h => isHeader(h, 'Upgrade')),
        sendAuthHeader: !headers.some(h => isHeader(h, 'Authorization') && unquote(h[2]) === ''),
        tls: protocols ? protocols.slice(1).filter(v => typeof v === 'string' && v).join(' ') : DEFAULT_TLS,
        largeHeaders: main.some(c => c[0] === 'proxy_buffer_size'),
        snippets: main.filter(isSnippetInclude).map(c => String(c[1])),
        defaultServer: main.some(isDefaultListen),
        readTimeout: String(findAll(host, n => n[0] === 'proxy_read_timeout')[0]?.[1] ?? ''),
        uploadTimeout: readUploadTimeout(host, main),
        maxUploadSize: String(main.find(c => c[0] === 'client_max_body_size')?.[1] ?? ''),
        streamUploads: findAll(host, n => n[0] === 'proxy_request_buffering' && n[1] === 'off').length > 0,
        streaming: findAll(host, n => n[0] === 'proxy_buffering' && n[1] === 'off').length > 0,
        noIndex: main.some(c => isAddHeader(c, ROBOTS_HEADER)),
        hsts: main.some(c => isAddHeader(c, HSTS_HEADER)),
        allowedNetworks: main.some(c => c[0] === 'deny' && c[1] === 'all')
            ? main.filter(c => c[0] === 'allow').map(c => String(c[1])).join(', ') : '',
        backendHttps: findAll(host, n => n[0] === 'proxy_pass' && /^https:\/\//.test(String(n[1]))).length > 0,
        compression: main.some(c => c[0] === 'gzip_types'),
    };
}

/** The Advanced fields the Static form offers (the other options don't apply to static files). */
export const STATIC_ADVANCED_FIELDS = ['defaultServer', 'tls', 'hsts', 'noIndex', 'compression', 'allowedNetworks', 'largeHeaders', 'snippets'] as const;

/** Options a Static host is saved with: only its fields, the rest at their defaults. */
export function staticFlags(flags: QuickOptionFlags): QuickOptionFlags {
    const picked = Object.fromEntries(STATIC_ADVANCED_FIELDS.map(f => [f, flags[f]]));
    return { ...DEFAULT_QUICK_FLAGS, ...picked, httpsRedirect: flags.httpsRedirect, sendAuthHeader: true };
}
