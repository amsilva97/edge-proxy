import type { HttpHost } from '@/types/types';

// The config trees the quick generators start from. Used by the Save*HostAsync actions, and by
// Sync's type detection to rebuild a host from the options it reads back.

export const UPSTREAM_NAME = 'backends';
// `return` code and URL are separate values: one value holding both would be written quoted, which nginx rejects
const HTTPS_REDIRECT_URL = 'https://$host$request_uri';
const AUTH_REALM = 'Authorization Required';

type Node = unknown[];

export function stripScheme(destination: string): string {
    return destination.replace(/^https?:\/\//, '');
}

function httpsRedirectServer(source: string): Node {
    return ['server', [['listen', 80], ['server_name', source], ['return', 301, HTTPS_REDIRECT_URL]]];
}

function basicAuth(accessRole: string | null): Node[] {
    // stored unquoted: the nginx builder adds the quotes the realm needs
    return accessRole ? [['auth_basic', AUTH_REALM], ['auth_basic_user_file', accessRole]] : [];
}

function sslLines(ssl: string | null): Node[] {
    return ssl ? [['ssl_certificate', ssl], ['ssl_certificate_key', ssl]] : [];
}

function mainListen(ssl: string | null): Node {
    return ['listen', ssl ? 443 : 80, '', ssl ? 'ssl' : ''];
}

export function buildProxyBase(source: string, destination: string, ssl: string | null, accessRole: string | null): HttpHost {
    const location: Node = ['location', '/', [
        ['proxy_pass', 'http://' + stripScheme(destination)],
        ['proxy_set_header', 'Host', '$host'],
        ['proxy_set_header', 'X-Real-IP', '$remote_addr'],
        ['proxy_set_header', 'X-Forwarded-For', '$proxy_add_x_forwarded_for'],
        ['proxy_set_header', 'X-Forwarded-Proto', '$scheme'],
    ]];
    const main: Node = ['server', [mainListen(ssl), ['server_name', source], ...basicAuth(accessRole), ...sslLines(ssl), location]];
    return [...(ssl ? [httpsRedirectServer(source)] : []), main] as unknown as HttpHost;
}

export function buildLoadbalancerBase(source: string, servers: string[], ssl: string | null, accessRole: string | null): HttpHost {
    const upstream: Node = ['upstream', UPSTREAM_NAME, servers.map(s => ['server', s])];
    const location: Node = ['location', '/', [['proxy_pass', `http://${UPSTREAM_NAME}`]]];
    const main: Node = ['server', [mainListen(ssl), ['server_name', source], ...basicAuth(accessRole), ...sslLines(ssl), location]];
    return [upstream, ...(ssl ? [httpsRedirectServer(source)] : []), main] as unknown as HttpHost;
}

export function buildStaticBase(source: string, pathToFile: string, isSpa: boolean, ssl: string | null, accessRole: string | null): HttpHost {
    const location: Node = ['location', '/', [['try_files', '$uri', '$uri/', isSpa ? '/index.html' : '=404']]];
    const main: Node = ['server', [
        mainListen(ssl), ['server_name', source], ['root', pathToFile], ['index', 'index.html'],
        ...basicAuth(accessRole), ...sslLines(ssl), location,
    ]];
    return [...(ssl ? [httpsRedirectServer(source)] : []), main] as unknown as HttpHost;
}

export function buildRedirectBase(source: string, destination: string, isPermanent: boolean): HttpHost {
    return [['server', [
        ['listen', 80],
        ['server_name', source],
        ['return', isPermanent ? 301 : 302, `http://${stripScheme(destination)}`],
    ]]] as unknown as HttpHost;
}
