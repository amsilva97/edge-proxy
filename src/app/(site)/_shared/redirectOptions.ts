'use client';
import { EdgeProxy } from "@/libs/edgeProxy";
import { HttpHost, HttpHostMeta } from "@/types/types";
import { isDefaultListen, withDefaultFlag } from "./defaultServer";
import { DEFAULT_TLS, parseTls } from "./quickOptions";

// The Redirect quick generator in src/libs (protected) only writes `listen 80` and
// `return 301|302 http://<dest>`. The form saves through it (that sets the host's type), then this
// rewrites the server block with the full options and saves once more through SaveHttpHostAsync.
// On edit the options are read back from the saved tree.
//
//   ssl            listen 443 ssl + certificate; without it the redirect listens on port 80
//   httpsRedirect  with ssl: also `listen 80` in the same server, so http:// goes straight to the
//                  destination in one hop
//   scheme         http or https in front of the destination
//   keepPath       append $request_uri (path + query string)
//   isPermanent / keepMethod   302 (neither), 301 (permanent), 307 (keep method), 308 (both)
//   defaultServer  `default_server` on every listen line
//   tls            with ssl: `ssl_protocols <tls>` unless "default"

export type Scheme = 'http' | 'https';

export interface RedirectOptions {
    source: string;
    destination: string;
    scheme: Scheme;
    ssl: string | null;
    httpsRedirect: boolean;
    keepPath: boolean;
    isPermanent: boolean;
    keepMethod: boolean;
    defaultServer: boolean;
    tls: string;
}

export type RedirectFlags = Omit<RedirectOptions, 'source' | 'destination' | 'ssl'>;

export const DEFAULT_REDIRECT_FLAGS: RedirectFlags = {
    scheme: 'https', httpsRedirect: true, keepPath: true, isPermanent: false, keepMethod: false,
    defaultServer: false, tls: DEFAULT_TLS,
};

const KEEP_PATH = '$request_uri';

type Node = unknown[];

export function statusCode(isPermanent: boolean, keepMethod: boolean): number {
    if (keepMethod) return isPermanent ? 308 : 307;
    return isPermanent ? 301 : 302;
}

export function statusLabel(code: number): string {
    const labels: Record<number, string> = { 301: 'Permanent', 302: 'Temporary', 307: 'Temporary, keeps method', 308: 'Permanent, keeps method' };
    return `${code} ${labels[code] ?? ''}`.trim();
}

/** Strips a leading http:// or https:// so the destination field holds only host + path. */
export function splitScheme(value: string): { scheme: Scheme | null; rest: string } {
    const match = value.trim().match(/^(https?):\/\/(.*)$/i);
    return match ? { scheme: match[1].toLowerCase() as Scheme, rest: match[2] } : { scheme: null, rest: value.trim() };
}

function buildServer(options: RedirectOptions): Node {
    const listens: Node[] = options.ssl
        ? [["listen", 443, "", "ssl"], ...(options.httpsRedirect ? [["listen", 80]] : [])]
        : [["listen", 80]];
    const versions = options.ssl ? parseTls(options.tls).versions : [];
    const certs: Node[] = options.ssl ? [
        ["ssl_certificate", options.ssl], ["ssl_certificate_key", options.ssl],
        ...(versions.length ? [["ssl_protocols", ...versions]] : []),
    ] : [];
    const target = `${options.scheme}://${options.destination}${options.keepPath ? KEEP_PATH : ''}`;
    return ["server", [
        ...listens.map(l => withDefaultFlag(l, options.defaultServer)),
        ["server_name", options.source],
        ...certs,
        ["return", `${statusCode(options.isPermanent, options.keepMethod)} ${target}`],
    ]];
}

/** Rewrites a host the Redirect generator has just saved with the full options. Saves only if needed. */
export async function applyRedirectOptions(name: string, meta: HttpHostMeta, options: RedirectOptions): Promise<HttpHostMeta> {
    const current = await EdgeProxy.GetHttpHostAsync(name);
    const updated = [buildServer(options)];
    if (JSON.stringify(updated) === JSON.stringify(current)) return meta;
    return EdgeProxy.SaveHttpHostAsync(name, updated as unknown as HttpHost);
}

function childList(node: Node): Node[] {
    const last = node[node.length - 1];
    return Array.isArray(last) ? last as Node[] : [];
}

export interface ReadRedirect extends RedirectFlags {
    destination: string;
    ssl: string | null;
    status: number;
}

/** Reads the options back from a saved redirect host. Returns null when it has no `return` line. */
export async function readRedirectOptions(name: string): Promise<ReadRedirect | null> {
    const host = await EdgeProxy.GetHttpHostAsync(name) as unknown as Node[];
    const server = host.find(n => n[0] === 'server');
    if (!server) return null;
    const children = childList(server);
    const ret = children.find(c => c[0] === 'return');
    if (!ret) return null;
    const [codeText, ...urlParts] = String(ret.slice(1).filter(v => v !== '').join(' ')).trim().split(/\s+/);
    const status = Number(codeText);
    const url = urlParts.join(' ');
    const { scheme, rest } = splitScheme(url);
    const keepPath = rest.endsWith(KEEP_PATH);
    const certLine = children.find(c => c[0] === 'ssl_certificate');
    const hasSsl = !!certLine;
    const listens80 = children.some(c => c[0] === 'listen' && String(c[1]) === '80');
    const protocols = children.find(c => c[0] === 'ssl_protocols');
    return {
        destination: keepPath ? rest.slice(0, -KEEP_PATH.length) : rest,
        ssl: certLine ? String(certLine[1]) : null,
        scheme: scheme ?? 'http',
        httpsRedirect: !hasSsl || listens80,
        keepPath,
        isPermanent: status === 301 || status === 308,
        keepMethod: status === 307 || status === 308,
        defaultServer: children.some(isDefaultListen),
        tls: protocols ? protocols.slice(1).filter(v => typeof v === 'string' && v).join(' ') : DEFAULT_TLS,
        status,
    };
}
