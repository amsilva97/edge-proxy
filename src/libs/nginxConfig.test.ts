import { describe, expect, test } from 'vitest';
import path from 'path';
import { BuildNginxConfig, FindUsedDirectiveValues, ParseNginxConfig } from './nginxConfig';

const ROOT = path.resolve('/etc/nginx');
const ssl = (file: string) => path.join(ROOT, 'ssl', file);

function roundTrip(config: string, certExts: Record<string, string> = {}): string {
    return BuildNginxConfig(ParseNginxConfig(config, ROOT, { knownSsls: certExts }), { nginxRoot: ROOT, certExts });
}

describe('ParseNginxConfig', () => {
    test('keeps every value of an unknown directive', () => {
        const blocks = ParseNginxConfig('not_a_real_directive $user "a b" c;', ROOT);
        expect(blocks).toEqual([['custom_directive', 'not_a_real_directive', '$user "a b" c']]);
    });

    test('names ssl files by their stem, whatever the certificate extension', () => {
        const blocks = ParseNginxConfig(
            `ssl_certificate ${ssl('austinmsilva.com.crt')}; ssl_certificate_key ${ssl('austinmsilva.com.key')};`,
            ROOT,
            { knownSsls: { 'austinmsilva.com': '.crt' } },
        );
        expect(blocks).toEqual([
            ['ssl_certificate', 'austinmsilva.com'],
            ['ssl_certificate_key', 'austinmsilva.com'],
        ]);
    });

    test('keeps ssl files that are not a known cert/key pair as paths', () => {
        const blocks = ParseNginxConfig(
            `ssl_certificate ${ssl('fullchain.pem')}; ssl_certificate_key ${ssl('privkey.pem')}; ssl_certificate_key ${ssl('a.com.pem')};`,
            ROOT,
            { knownSsls: { 'a.com': '.pem' } },
        );
        expect(blocks).toEqual([
            ['ssl_certificate', ssl('fullchain.pem')],
            ['ssl_certificate_key', ssl('privkey.pem')],
            ['ssl_certificate_key', ssl('a.com.pem')],
        ]);
    });

    test('keeps backslashes in quoted regexes and unescapes quotes', () => {
        const blocks = ParseNginxConfig(String.raw`rewrite "^/(.*)\.html$" "/x \"y\"";`, ROOT);
        expect(blocks).toEqual([['rewrite', String.raw`^/(.*)\.html$`, '/x "y"']]);
    });

    test('keeps includes outside the snippets folder as absolute paths', () => {
        const blocks = ParseNginxConfig('include proxy_params;', ROOT);
        expect(blocks).toEqual([['include', path.join(ROOT, 'proxy_params')]]);
    });

    test('names includes inside the snippets folder by file name', () => {
        const blocks = ParseNginxConfig(`include ${path.join(ROOT, 'snippets', 'fastcgi-php.conf')};`, ROOT);
        expect(blocks).toEqual([['include', 'fastcgi-php.conf']]);
    });
});

describe('BuildNginxConfig', () => {
    test('writes certificates with the extension they were imported with', () => {
        const out = roundTrip(
            `ssl_certificate ${ssl('a.com.crt')}; ssl_certificate_key ${ssl('a.com.key')};`,
            { 'a.com': '.crt' },
        );
        expect(out).toContain(`ssl_certificate ${ssl('a.com.crt')};`);
        expect(out).toContain(`ssl_certificate_key ${ssl('a.com.key')};`);
    });

    test('writes unpaired ssl paths back unchanged', () => {
        expect(roundTrip(`ssl_certificate ${ssl('fullchain.pem')};`)).toBe(`ssl_certificate ${ssl('fullchain.pem')};\n`);
    });

    test('defaults to .cert for app-created certificates', () => {
        const out = BuildNginxConfig([['ssl_certificate', 'mine' as never]], { nginxRoot: ROOT });
        expect(out).toBe(`ssl_certificate ${ssl('mine.cert')};\n`);
    });

    test('re-quotes values that contain spaces', () => {
        const out = roundTrip('server { add_header X-Robots-Tag "noindex, nofollow" always; }');
        expect(out).toContain('add_header X-Robots-Tag "noindex, nofollow" always;');
    });

    test('keeps regex backslashes when rebuilding', () => {
        const out = roundTrip(String.raw`location ~ "\.php$" { return 404; }`);
        expect(out).toContain(String.raw`location ~ \.php$ {`);
    });

    test('writes absolute include paths back unchanged', () => {
        expect(roundTrip('include /etc/nginx/cloudflare-realip.conf;')).toBe(
            `include ${path.join(ROOT, 'cloudflare-realip.conf')};\n`,
        );
    });

    test('keeps explicit empty values', () => {
        expect(roundTrip('proxy_set_header Content-Length "";')).toBe('proxy_set_header Content-Length "";\n');
    });

    test('keeps directives that take no value, such as internal', () => {
        expect(roundTrip('location = /oauth2/auth { internal; }')).toBe('location = /oauth2/auth {\n    internal;\n}\n');
    });

    test('round-trips known blocks with more header values than slots', () => {
        const out = roundTrip('server { location ~ ^/api/ { proxy_pass http://app; } location ^~ /banners/ { root /var/www; } }');
        expect(out).toContain('location ~ ^/api/ {');
        expect(out).toContain('proxy_pass http://app;');
        expect(out).toContain('location ^~ /banners/ {');
    });

    test('round-trips unknown blocks with several header values', () => {
        const out = roundTrip('map $http_upgrade $connection_upgrade { default upgrade; "" close; }');
        expect(out).toContain('map $http_upgrade $connection_upgrade {');
        expect(out).toContain('default upgrade;');
        expect(out).toContain('"" close;');
    });
});

describe('FindUsedDirectiveValues', () => {
    test('lists app ssl names and skips paths outside the ssl folder', () => {
        const blocks = ParseNginxConfig(
            `server { ssl_certificate ${ssl('a.com.crt')}; ssl_certificate_key /etc/letsencrypt/live/b/privkey.pem; }`,
            ROOT,
            { knownSsls: { 'a.com': '.crt' } },
        );
        expect(FindUsedDirectiveValues(blocks, 'ssl')).toEqual(['a.com']);
    });

    test('finds snippets inside blocks with several header values', () => {
        const blocks = ParseNginxConfig(
            String.raw`server { location ~ \.php$ { include ` + path.join(ROOT, 'snippets', 'fastcgi-php.conf') + '; } }',
            ROOT,
        );
        expect(FindUsedDirectiveValues(blocks, 'snippet')).toEqual(['fastcgi-php.conf']);
    });
});
