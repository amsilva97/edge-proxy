import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { SyncDataFromNginxAsync } from './edgeSync';

let tmp: string;
let nginxRoot: string;
let dataRoot: string;
let backupRoot: string;

async function write(file: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
}

async function readJson<T = unknown>(file: string): Promise<T> {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
}

async function exists(file: string): Promise<boolean> {
    return fs.access(file).then(() => true, () => false);
}

/** Symlinks need admin rights on Windows, so fall back to a copy there */
async function link(target: string, linkPath: string): Promise<void> {
    await fs.mkdir(path.dirname(linkPath), { recursive: true });
    try { await fs.symlink(target, linkPath); }
    catch { await fs.copyFile(target, linkPath); }
}

const avail = (name: string) => path.join(nginxRoot, 'sites-available', name);
const enabled = (name: string) => path.join(nginxRoot, 'sites-enabled', name);
const host = (name: string, ext: 'json' | 'meta') => path.join(dataRoot, 'http-hosts', `${name}.${ext}`);
const sync = () => SyncDataFromNginxAsync({ nginxRoot, dataRoot, backupRoot, now: new Date('2026-11-28T20:00:00Z') });

beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'edge-sync-'));
    nginxRoot = path.join(tmp, 'nginx');
    dataRoot = path.join(tmp, 'data');
    backupRoot = path.join(tmp, 'data-backups');
    await fs.mkdir(path.join(nginxRoot, 'sites-available'), { recursive: true });
    await fs.mkdir(path.join(nginxRoot, 'sites-enabled'), { recursive: true });
});

afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
});

describe('hosts', () => {
    test('enabled sites (linked or plain files) become enabled hosts', async () => {
        await write(avail('home'), 'server { listen 80; server_name home; }');
        await link(avail('home'), enabled('home'));
        await write(enabled('git-lab'), 'server { listen 443; server_name gitlab; }');

        const report = await sync();

        expect(report.hosts.added.sort()).toEqual(['git-lab', 'home']);
        expect(await readJson(host('home', 'meta'))).toMatchObject({ label: 'home', isEnabled: true });
        expect(await readJson(host('git-lab', 'meta'))).toMatchObject({ isEnabled: true });
        expect(await readJson(host('git-lab', 'json'))).toEqual([
            ['server', [['listen', '443'], ['server_name', 'gitlab']]],
        ]);
    });

    test('sites only in sites-available become disabled hosts, backups are skipped', async () => {
        await write(avail('typicalpanda-root'), 'server { listen 80; }');
        await write(avail('adv-open-project.disabled'), 'server { listen 443; }');
        await write(avail('default'), 'server { listen 80; }');
        await write(avail('default.bak'), 'server { listen 81; }');
        await write(avail('home.bak-2026-11-02'), 'server { listen 82; }');
        await link(avail('default'), enabled('default'));

        const report = await sync();

        expect(report.hosts.added.sort()).toEqual(['adv-open-project', 'default', 'typicalpanda-root']);
        expect(await readJson(host('typicalpanda-root', 'meta'))).toMatchObject({ isEnabled: false });
        expect(await readJson(host('adv-open-project', 'meta'))).toMatchObject({ isEnabled: false });
        expect(await readJson(host('default', 'meta'))).toMatchObject({ isEnabled: true });
        expect(await exists(host('default.bak', 'json'))).toBe(false);
    });

    test('nginx overwrites a stale host record but keeps its type', async () => {
        await write(enabled('git-lab'), 'server { listen 443; server_name gitlab.new; }');
        await write(host('git-lab', 'json'), JSON.stringify([['server', [['server_name', 'gitlab.old']]]]));
        await write(host('git-lab', 'meta'), JSON.stringify({ label: 'git-lab', isEnabled: false, type: 1, quickSetup: { source: 'x' } }));

        const report = await sync();

        expect(report.hosts.changed).toEqual(['git-lab']);
        expect(JSON.stringify(await readJson(host('git-lab', 'json')))).toContain('gitlab.new');
        expect(await readJson(host('git-lab', 'meta'))).toMatchObject({ isEnabled: true, type: 1, quickSetup: { source: 'x' } });
    });

    test('app-disabled hosts with no nginx file are kept and marked disabled', async () => {
        await write(host('mine', 'json'), JSON.stringify([['server', [['listen', 80]]]]));
        await write(host('mine', 'meta'), JSON.stringify({ label: 'mine', isEnabled: true }));

        const report = await sync();

        expect(report.hosts.removed).toEqual([]);
        expect(await readJson(host('mine', 'meta'))).toMatchObject({ isEnabled: false });
    });

    test('meta files with no config anywhere are removed', async () => {
        await write(host('ghost', 'meta'), JSON.stringify({ label: 'ghost', isEnabled: true }));

        const report = await sync();

        expect(report.hosts.removed).toEqual(['ghost']);
        expect(await exists(host('ghost', 'meta'))).toBe(false);
    });

    test('keeps .conf in the name so enabling writes the same file', async () => {
        await write(enabled('shop.conf'), 'server { listen 80; }');

        const report = await sync();

        expect(report.hosts.added).toEqual(['shop.conf']);
        expect(await exists(host('shop.conf', 'json'))).toBe(true);
    });

    test('a disabled host keeps the app copy when sites-available has an older one', async () => {
        await write(avail('foo'), 'server { server_name old; }');
        await write(host('foo', 'json'), JSON.stringify([['server', [['server_name', 'edited']]]]));
        await write(host('foo', 'meta'), JSON.stringify({ label: 'foo', isEnabled: true }));

        const report = await sync();

        expect(JSON.stringify(await readJson(host('foo', 'json')))).toContain('edited');
        expect(await readJson(host('foo', 'meta'))).toMatchObject({ isEnabled: false });
        expect(report.warnings.join('\n')).toContain('foo');
    });

    test('a broken data file is reported and left alone instead of stopping the sync', async () => {
        await write(host('broken', 'json'), '{not json');
        await write(path.join(dataRoot, 'roles', '.DS_Store'), 'junk');
        await write(path.join(dataRoot, 'roles', 'bad'), '{oops');
        await write(enabled('ok'), 'server { listen 80; }');

        const report = await sync();

        expect(report.hosts.added).toEqual(['ok']);
        expect(await fs.readFile(host('broken', 'json'), 'utf8')).toBe('{not json');
        expect(report.warnings.join('\n')).toContain('broken.json');
        expect(report.warnings.join('\n')).toContain(path.join('roles', 'bad'));
    });

    test('never writes to the nginx folder', async () => {
        await write(enabled('git-lab'), '# keep this comment\nserver { listen 443; }');

        await sync();

        expect(await fs.readFile(enabled('git-lab'), 'utf8')).toBe('# keep this comment\nserver { listen 443; }');
        expect((await fs.readdir(path.join(nginxRoot, 'sites-enabled')))).toEqual(['git-lab']);
    });
});

describe('ssl', () => {
    const sslFile = (name: string) => path.join(nginxRoot, 'ssl', name);
    const sslData = (name: string, ext: 'json' | 'meta') => path.join(dataRoot, 'ssl', `${name}.${ext}`);

    test('pairs certificates with keys and records which hosts use them', async () => {
        await write(sslFile('a.com.crt'), 'CERT-A');
        await write(sslFile('a.com.key'), 'KEY-A');
        await write(sslFile('client.csr'), 'CSR');
        await write(enabled('site'), `server { ssl_certificate ${sslFile('a.com.crt')}; ssl_certificate_key ${sslFile('a.com.key')}; }`);

        const report = await sync();

        expect(report.ssls.added).toEqual(['a.com']);
        expect(await readJson(sslData('a.com', 'json'))).toEqual({ label: 'a.com', cert: 'CERT-A', key: 'KEY-A' });
        expect(await readJson(sslData('a.com', 'meta'))).toEqual({ label: 'a.com', isEnabled: true, certExt: '.crt', attachedTo: ['site'] });
        expect(await readJson(host('site', 'meta'))).toMatchObject({ usedSsls: ['a.com'] });
    });

    test('keeps certificates without a key file as plain paths', async () => {
        await write(sslFile('fullchain.pem'), 'CERT');
        await write(enabled('site'), `server { ssl_certificate ${sslFile('fullchain.pem')}; }`);

        const report = await sync();

        expect(report.ssls.added).toEqual([]);
        expect(await readJson(host('site', 'meta'))).toMatchObject({ usedSsls: [] });
        expect(await readJson(host('site', 'json'))).toEqual([['server', [['ssl_certificate', sslFile('fullchain.pem')]]]]);
    });

    test('app-disabled certificates are kept and marked disabled', async () => {
        await write(sslData('old', 'json'), JSON.stringify({ label: 'old', cert: 'C', key: 'K' }));
        await write(sslData('old', 'meta'), JSON.stringify({ label: 'old', isEnabled: true, attachedTo: ['gone'] }));

        await sync();

        expect(await readJson(sslData('old', 'meta'))).toMatchObject({ isEnabled: false, attachedTo: [] });
    });
});

describe('snippets', () => {
    const snippetFile = (name: string) => path.join(nginxRoot, 'snippets', name);
    const snippetData = (name: string, ext: 'json' | 'meta') => path.join(dataRoot, 'snippets', `${name}.${ext}`);

    test('adds snippets from nginx, links hosts and removes stale ones', async () => {
        await write(snippetFile('fastcgi-php.conf'), 'fastcgi_index index.php;');
        await write(snippetData('stale', 'json'), '[]');
        await write(snippetData('stale', 'meta'), '{}');
        await write(enabled('php'), `server { include ${snippetFile('fastcgi-php.conf')}; include proxy_params; }`);

        const report = await sync();

        expect(report.snippets.added).toEqual(['fastcgi-php.conf']);
        expect(report.snippets.removed).toEqual(['stale']);
        expect(await readJson(snippetData('fastcgi-php.conf', 'meta'))).toEqual({ label: 'fastcgi-php.conf', attachedTo: ['php'] });
        expect(await readJson(host('php', 'meta'))).toMatchObject({ usedSnippets: ['fastcgi-php.conf'] });
        expect(await exists(snippetData('stale', 'json'))).toBe(false);
    });
});

describe('roles', () => {
    test('creates roles from htpasswd files and keeps existing passwords', async () => {
        await write(path.join(nginxRoot, 'roles', 'admins'), 'admins:$2a$hash\nbob:$2a$bob\n');
        await write(path.join(dataRoot, 'roles', 'keep'), JSON.stringify({ name: 'keep', pass: 'secret', inheritedBy: [], attachedTo: ['x'] }));
        await write(path.join(nginxRoot, 'roles', 'keep'), 'keep:secret\n');
        await write(enabled('site'), `server { auth_basic_user_file ${path.join(nginxRoot, 'roles', 'admins')}; }`);

        const report = await sync();

        expect(report.roles.added).toEqual(['admins', 'bob']);
        expect(await readJson(path.join(dataRoot, 'roles', 'admins'))).toEqual({
            name: 'admins', pass: '$2a$hash', inheritedBy: ['bob'], attachedTo: ['site'],
        });
        // members get their own record, so rewriting the htpasswd file keeps them
        expect(await readJson(path.join(dataRoot, 'roles', 'bob'))).toEqual({
            name: 'bob', pass: '$2a$bob', inheritedBy: [], attachedTo: [],
        });
        expect(await readJson(path.join(dataRoot, 'roles', 'keep'))).toEqual({
            name: 'keep', pass: 'secret', inheritedBy: [], attachedTo: [],
        });
    });
});

describe('backups', () => {
    test('copies the data folder before changing it', async () => {
        await write(host('mine', 'json'), '[]');
        await write(host('mine', 'meta'), '{}');

        const report = await sync();

        expect(report.backupPath).toBe(path.join(backupRoot, 'sync-20261128T200000Z'));
        expect(await exists(path.join(report.backupPath!, 'http-hosts', 'mine.json'))).toBe(true);
    });

    test('skips the backup when there is no data folder yet', async () => {
        const report = await sync();
        expect(report.backupPath).toBeNull();
    });
});
