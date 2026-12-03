import { describe, expect, test } from 'vitest';
import { HttpHost, HttpProxyType } from '@/types/types';
import { BuildNginxConfig, ParseNginxConfig } from './nginxConfig';
import { buildLoadbalancerBase, buildProxyBase, buildStaticBase } from './quickBuilders';
import { detectQuickHost, isSameConfig } from './quickDetect';
import { DEFAULT_QUICK_FLAGS, applyQuickTransform, readQuickFlags, staticFlags, type QuickOptions } from './quickOptions';
import { DEFAULT_REDIRECT_FLAGS, buildRedirectHost } from './quickRedirect';

const NGINX_ROOT = '/etc/nginx';
const CERT_EXTS = { 'example.com': '.crt' };

/** What Sync sees: the host written to nginx as text, then parsed back. */
function throughNginx(host: HttpHost): HttpHost {
    const text = BuildNginxConfig(host, { nginxRoot: NGINX_ROOT, certExts: CERT_EXTS });
    return ParseNginxConfig(text, NGINX_ROOT, { knownSsls: CERT_EXTS });
}

function parse(text: string): HttpHost {
    return ParseNginxConfig(text, NGINX_ROOT, { knownSsls: CERT_EXTS });
}

const options = (extra: Partial<QuickOptions> = {}): QuickOptions => ({ ...DEFAULT_QUICK_FLAGS, ssl: null, accessRole: null, ...extra });

describe('detectQuickHost', () => {
    test('a proxy with SSL, a role and Advanced options is detected after a round trip through nginx', () => {
        const opts = options({
            ssl: 'example.com', accessRole: 'admins', httpsRedirect: false, websocket: true, tls: 'TLSv1.2 TLSv1.3',
            readTimeout: '1h', uploadTimeout: '10m', maxUploadSize: '0', snippets: ['oauth2-login'], defaultServer: true,
            hsts: true, noIndex: true, allowedNetworks: '10.0.0.0/8, 192.168.1.20', backendHttps: true, compression: true,
            streaming: true, streamUploads: true, largeHeaders: true,
        });
        const host = applyQuickTransform(buildProxyBase('app.example.com', 'app.lxc:3000', 'example.com', 'admins'), opts);

        expect(detectQuickHost(throughNginx(host))).toEqual({
            type: HttpProxyType.Proxy,
            quickSetup: { source: 'app.example.com', destination: 'app.lxc:3000', ssl: 'example.com', accessRole: 'admins' },
        });
    });

    test('a load balancer is detected with its servers', () => {
        const host = applyQuickTransform(buildLoadbalancerBase('lb.example.com', ['a.lxc:80', 'b.lxc:80 weight=2'], 'example.com', null),
            options({ ssl: 'example.com' }));

        expect(detectQuickHost(throughNginx(host))).toEqual({
            type: HttpProxyType.Loadbalancer,
            quickSetup: { source: 'lb.example.com', servers: 'a.lxc:80,b.lxc:80 weight=2', ssl: 'example.com', accessRole: null },
        });
    });

    test('a static site is detected', () => {
        const host = applyQuickTransform(buildStaticBase('www.example.com', '/var/www/site', true, null, null),
            { ...staticFlags({ ...DEFAULT_QUICK_FLAGS, noIndex: true }), ssl: null, accessRole: null });

        expect(detectQuickHost(throughNginx(host))).toEqual({
            type: HttpProxyType.Static,
            quickSetup: { source: 'www.example.com', pathToFile: '/var/www/site', isSpa: 'true', ssl: null, accessRole: null },
        });
    });

    test('a redirect is detected', () => {
        const host = buildRedirectHost({
            ...DEFAULT_REDIRECT_FLAGS, source: 'old.example.com', destination: 'new.example.com', ssl: 'example.com', isPermanent: true,
        });

        expect(detectQuickHost(throughNginx(host))).toEqual({
            type: HttpProxyType.Redirect,
            quickSetup: { source: 'old.example.com', destination: 'new.example.com', isPermanent: 'true' },
        });
    });

    test('snippets in any order are detected, in that order', () => {
        const host = applyQuickTransform(buildProxyBase('app.example.com', 'app.lxc:3000', null, null), options({ snippets: ['second', 'first'] }));
        const read = parse(BuildNginxConfig(host, { nginxRoot: NGINX_ROOT }));

        expect(detectQuickHost(read)?.type).toBe(HttpProxyType.Proxy);
        expect(readQuickFlags(read).snippets).toEqual(['second', 'first']);
    });

    test('line order inside a block does not matter', () => {
        const host = parse(`server {
            location / {
                proxy_set_header X-Forwarded-Proto $scheme;
                proxy_set_header X-Forwarded-Host $host;
                proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
                proxy_set_header X-Real-IP $remote_addr;
                proxy_set_header Host $host;
                proxy_pass http://app.lxc:3000;
            }
            server_name app.example.com;
            listen 80;
        }`);

        expect(detectQuickHost(host)?.type).toBe(HttpProxyType.Proxy);
    });

    test('a line the form does not write keeps the host Advanced', () => {
        const host = applyQuickTransform(buildProxyBase('app.example.com', 'app.lxc:3000', null, null), options());
        const text = BuildNginxConfig(host, { nginxRoot: NGINX_ROOT }).replace('server_name app.example.com;', 'server_name app.example.com;\n    access_log off;');

        expect(detectQuickHost(parse(text))).toBeNull();
    });

    test('a static site with options the Static form lacks stays Advanced', () => {
        const host = applyQuickTransform(buildStaticBase('www.example.com', '/var/www', false, null, null), options({ maxUploadSize: '50m' }));

        expect(detectQuickHost(throughNginx(host))).toBeNull();
    });

    test('a certificate outside the ssl folder stays Advanced', () => {
        const host = parse(`server {
            listen 80;
            server_name old.example.com;
            ssl_certificate /root/cert.pem;
            ssl_certificate_key /root/cert.key;
            return 302 http://new.example.com;
        }`);

        expect(detectQuickHost(host)).toBeNull();
    });
});

describe('isSameConfig', () => {
    test('allow/deny order matters', () => {
        const a = parse('server { allow 10.0.0.0/8; deny all; }');
        const b = parse('server { deny all; allow 10.0.0.0/8; }');
        expect(isSameConfig(a, b)).toBe(false);
    });

    test('include order matters (snippets run in the order listed)', () => {
        expect(isSameConfig(parse('server { include a; include b; }'), parse('server { include b; include a; }'))).toBe(false);
    });

    test('regex location order matters, prefix location order does not', () => {
        const regexA = parse('server { location ~ \\.php$ { return 403; } location ~ ^/admin { return 404; } }');
        const regexB = parse('server { location ~ ^/admin { return 404; } location ~ \\.php$ { return 403; } }');
        const prefixA = parse('server { location /a { return 403; } location /b { return 404; } }');
        const prefixB = parse('server { location /b { return 404; } location /a { return 403; } }');
        expect(isSameConfig(regexA, regexB)).toBe(false);
        expect(isSameConfig(prefixA, prefixB)).toBe(true);
    });

    test('quoting and number/string storage do not matter', () => {
        expect(isSameConfig(
            [['server', [['listen', 443, '', 'ssl'], ['auth_basic', '"Authorization Required"']]]] as unknown as HttpHost,
            [['server', [['listen', '443', 'ssl'], ['auth_basic', 'Authorization Required']]]] as unknown as HttpHost,
        )).toBe(true);
    });
});
