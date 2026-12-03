import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { HttpProxyType } from '@/types/types';

vi.mock('./nginxApply', () => ({ applyNginxChangesAsync: vi.fn(async () => ({ pending: false, lastCheck: null })) }));
vi.mock('./auth.actions', () => ({ checkSession: vi.fn(async () => true) }));

// The actions read the nginx root when they load and use the data folder relative to the working
// directory, so both point into a temp folder before the module is imported.
let tmp: string;
let nginxRoot: string;
let originalCwd: string;
let actions: typeof import('./edgeProxy.actions');

const avail = (name: string) => path.join(nginxRoot, 'sites-available', name);
const enabled = (name: string) => path.join(nginxRoot, 'sites-enabled', name);
const exists = (file: string) => fs.lstat(file).then(() => true, () => false);

beforeAll(async () => {
    originalCwd = process.cwd();
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'edge-actions-'));
    nginxRoot = path.join(tmp, 'nginx');
    process.env.NEXT_PUBLIC_NGINX_PATH = nginxRoot;
    process.chdir(tmp);
    actions = await import('./edgeProxy.actions');
});

afterAll(async () => {
    process.chdir(originalCwd);
    await fs.rm(tmp, { recursive: true, force: true });
});

beforeEach(async () => {
    await fs.rm(path.join(tmp, 'data'), { recursive: true, force: true });
    await fs.rm(nginxRoot, { recursive: true, force: true });
    await fs.mkdir(path.join(nginxRoot, 'sites-enabled'), { recursive: true });
});

describe('hosts keep their file in nginx', () => {
    test('a new host is written to sites-available and not enabled', async () => {
        await actions.SaveHttpProxyHostAsync('app', 'app.example.com', 'app.lxc:3000', null, null);

        expect(await fs.readFile(avail('app'), 'utf8')).toContain('proxy_pass http://app.lxc:3000;');
        expect(await exists(enabled('app'))).toBe(false);
    });

    test('enable links sites-enabled to the sites-available file; disable removes only the link', async () => {
        await actions.SaveHttpProxyHostAsync('app', 'app.example.com', 'app.lxc:3000', null, null);

        await actions.EnableHttpHostAsync('app');
        expect(await fs.readFile(enabled('app'), 'utf8')).toBe(await fs.readFile(avail('app'), 'utf8'));

        const meta = await actions.DisabledHttpHostAsync('app');
        expect(meta.isEnabled).toBe(false);
        expect(await exists(enabled('app'))).toBe(false);
        expect(await exists(avail('app'))).toBe(true);
    });

    test('saving a disabled host updates its sites-available file', async () => {
        await actions.SaveHttpProxyHostAsync('app', 'app.example.com', 'app.lxc:3000', null, null);
        await actions.SaveHttpProxyHostAsync('app', 'app.example.com', 'other.lxc:8080', null, null);

        expect(await fs.readFile(avail('app'), 'utf8')).toContain('proxy_pass http://other.lxc:8080;');
    });

    test('enabling replaces an old plain file in sites-enabled and an old .disabled copy', async () => {
        await fs.writeFile(enabled('app'), 'server { listen 81; }');
        await fs.mkdir(path.join(nginxRoot, 'sites-available'), { recursive: true });
        await fs.writeFile(avail('app.disabled'), 'server { listen 82; }');
        await actions.SaveHttpProxyHostAsync('app', 'app.example.com', 'app.lxc:3000', null, null);

        await actions.EnableHttpHostAsync('app');

        expect(await fs.readFile(enabled('app'), 'utf8')).toContain('app.lxc:3000');
        expect(await exists(avail('app.disabled'))).toBe(false);
    });

    test('delete removes the link, the file and the data records', async () => {
        await actions.SaveHttpProxyHostAsync('app', 'app.example.com', 'app.lxc:3000', null, null);
        await actions.EnableHttpHostAsync('app');

        await actions.DeleteHttpHostAsync('app');

        expect(await exists(enabled('app'))).toBe(false);
        expect(await exists(avail('app'))).toBe(false);
        expect(await exists(path.join(tmp, 'data', 'http-hosts', 'app.json'))).toBe(false);
        expect(await exists(path.join(tmp, 'data', 'http-hosts', 'app.meta'))).toBe(false);
    });

    test('names that hold a path are refused', async () => {
        await expect(actions.SaveHttpHostAsync('../evil', [])).rejects.toThrow('Invalid name');
        await expect(actions.DeleteHttpHostAsync('a/b')).rejects.toThrow('Invalid name');
    });

    test('quick hosts write `return <code> <url>` unquoted (nginx rejects one quoted value)', async () => {
        await actions.SaveSslCertKeyAsync('example.com', { label: 'example.com', cert: 'CERT', key: 'KEY' });
        await actions.SaveHttpRedirectHostAsync('old', 'old.example.com', 'new.example.com', true);
        await actions.SaveHttpStaticHostAsync('www', 'www.example.com', '/var/www', false, 'example.com', null);

        expect(await fs.readFile(avail('old'), 'utf8')).toContain('return 301 http://new.example.com;');
        expect(await fs.readFile(avail('www'), 'utf8')).toContain('return 301 https://$host$request_uri;');
    });
});

describe('certificates keep their files in nginx', () => {
    const sslFile = (dir: 'ssl' | 'ssl-disabled', file: string) => path.join(nginxRoot, dir, file);

    test('a new certificate goes to ssl-disabled; enable and disable move it between the folders', async () => {
        await actions.SaveSslCertKeyAsync('example.com', { label: 'example.com', cert: 'CERT', key: 'KEY' });
        expect(await fs.readFile(sslFile('ssl-disabled', 'example.com.cert'), 'utf8')).toBe('CERT');
        expect(await fs.readFile(sslFile('ssl-disabled', 'example.com.key'), 'utf8')).toBe('KEY');

        await actions.EnableSslCertKeyAsync('example.com');
        expect(await exists(sslFile('ssl', 'example.com.cert'))).toBe(true);
        expect(await exists(sslFile('ssl-disabled', 'example.com.cert'))).toBe(false);

        await actions.DisabledSslCertKeyAsync('example.com');
        expect(await exists(sslFile('ssl', 'example.com.key'))).toBe(false);
        expect(await fs.readFile(sslFile('ssl-disabled', 'example.com.key'), 'utf8')).toBe('KEY');
    });

    test('delete removes the certificate from both folders and the data', async () => {
        await actions.SaveSslCertKeyAsync('example.com', { label: 'example.com', cert: 'CERT', key: 'KEY' });
        await actions.EnableSslCertKeyAsync('example.com');

        await actions.DeleteSslCertKeyAsync('example.com');

        expect(await exists(sslFile('ssl', 'example.com.cert'))).toBe(false);
        expect(await exists(sslFile('ssl-disabled', 'example.com.cert'))).toBe(false);
        expect(await exists(path.join(tmp, 'data', 'ssl', 'example.com.meta'))).toBe(false);
    });
});

describe('Sync after app changes', () => {
    test('a disabled quick host survives a Sync with its type', async () => {
        await actions.SaveHttpRedirectHostAsync('old', 'old.example.com', 'new.example.com', false);
        await actions.EnableHttpHostAsync('old');
        await actions.DisabledHttpHostAsync('old');

        const report = await actions.SyncFromNginxAsync();

        expect(report.hosts.removed).toEqual([]);
        const meta = await actions.GetHttpHostMetaAsync('old');
        expect(meta).toMatchObject({ isEnabled: false, type: HttpProxyType.Redirect, quickSetup: { source: 'old.example.com', destination: 'new.example.com' } });
    });
});
