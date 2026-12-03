import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { BackupRoots, createBackupAsync, deleteBackupAsync, listBackupsAsync, restoreBackupAsync } from './backups';

let tmp: string;
let roots: BackupRoots;
const T1 = new Date('2026-12-01T10:00:00Z');
const T2 = new Date('2026-12-02T10:00:00Z');

async function write(file: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content);
}
const read = (file: string) => fs.readFile(file, 'utf8');
const exists = (file: string) => fs.lstat(file).then(() => true, () => false);
const nginx = (...p: string[]) => path.join(roots.nginxRoot, ...p);
const data = (...p: string[]) => path.join(roots.dataRoot, ...p);

beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'edge-backups-'));
    roots = { nginxRoot: path.join(tmp, 'nginx'), dataRoot: path.join(tmp, 'data'), backupRoot: path.join(tmp, 'data-backups') };
    await write(nginx('nginx.conf'), 'events {}');
    await write(nginx('sites-available', 'site'), 'v1');
    await write(data('http-hosts', 'site.json'), '[]');
    await write(data('auth.json'), '{"username":"old"}');
    await write(data('session.txt'), 'token');
    await write(data('settings.json'), '{"nginxApply":"test"}');
});

afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
});

describe('createBackupAsync', () => {
    test('copies the nginx and data folders, without the session token', async () => {
        const name = await createBackupAsync(roots, 'manual', T1);

        expect(name).toBe('manual_backup_20261201T100000Z');
        const dir = path.join(roots.backupRoot, name!);
        expect(await read(path.join(dir, 'nginx', 'sites-available', 'site'))).toBe('v1');
        expect(await exists(path.join(dir, 'data', 'http-hosts', 'site.json'))).toBe(true);
        expect(await exists(path.join(dir, 'data', 'session.txt'))).toBe(false);
    });

    test('adds a number when a backup with the same time exists', async () => {
        await createBackupAsync(roots, 'manual', T1);
        expect(await createBackupAsync(roots, 'manual', T1)).toBe('manual_backup_20261201T100000Z-1');
    });

    test('returns null when there is nothing to back up', async () => {
        await fs.rm(roots.nginxRoot, { recursive: true });
        await fs.rm(roots.dataRoot, { recursive: true });
        expect(await createBackupAsync(roots, 'manual', T1)).toBeNull();
    });
});

describe('listBackupsAsync', () => {
    test('lists backups newest first with their kind, and old sync- folders as not restorable', async () => {
        await createBackupAsync(roots, 'sync', T1);
        await createBackupAsync(roots, 'manual', T2);
        await write(path.join(roots.backupRoot, 'sync-20261130T090000Z', 'http-hosts', 'x.json'), '[]');
        await write(path.join(roots.backupRoot, 'not-a-backup', 'file'), 'x');

        const list = await listBackupsAsync(roots.backupRoot);

        expect(list.map(b => [b.name, b.kind, b.isRestorable])).toEqual([
            ['manual_backup_20261202T100000Z', 'manual', true],
            ['sync_backup_20261201T100000Z', 'sync', true],
            ['sync-20261130T090000Z', 'legacy', false],
        ]);
        expect(list[0].createdAt).toBe('2026-12-02T10:00:00Z');
        expect(list[0].sizeBytes).toBeGreaterThan(0);
    });

    test('is empty when the backup folder does not exist', async () => {
        expect(await listBackupsAsync(roots.backupRoot)).toEqual([]);
    });
});

describe('deleteBackupAsync', () => {
    test('removes the backup', async () => {
        const name = (await createBackupAsync(roots, 'manual', T1))!;
        await deleteBackupAsync(roots.backupRoot, name);
        expect(await listBackupsAsync(roots.backupRoot)).toEqual([]);
    });

    test('refuses names that are not backups', async () => {
        await expect(deleteBackupAsync(roots.backupRoot, '../data')).rejects.toThrow('Unknown backup');
    });
});

describe('restoreBackupAsync', () => {
    test('puts nginx and data back, keeps login and settings, and backs up the current state first', async () => {
        const name = (await createBackupAsync(roots, 'manual', T1))!;
        await write(nginx('sites-available', 'site'), 'v2');
        await write(nginx('sites-available', 'added-later'), 'x');
        await write(data('http-hosts', 'added-later.json'), '[]');
        await write(data('auth.json'), '{"username":"new"}');
        await write(data('settings.json'), '{"nginxApply":"off"}');

        const safety = await restoreBackupAsync(roots, name, T2);

        expect(safety).toBe('restore_backup_20261202T100000Z');
        expect(await read(nginx('sites-available', 'site'))).toBe('v1');
        expect(await exists(nginx('sites-available', 'added-later'))).toBe(false);
        expect(await exists(data('http-hosts', 'added-later.json'))).toBe(false);
        expect(await read(data('auth.json'))).toBe('{"username":"new"}');
        expect(await read(data('settings.json'))).toBe('{"nginxApply":"off"}');
        expect(await read(data('session.txt'))).toBe('token');
        expect(await read(path.join(roots.backupRoot, safety!, 'nginx', 'sites-available', 'site'))).toBe('v2');
    });

    test('refuses an old data-only backup', async () => {
        await write(path.join(roots.backupRoot, 'sync-20261130T090000Z', 'http-hosts', 'x.json'), '[]');
        await expect(restoreBackupAsync(roots, 'sync-20261130T090000Z', T2)).rejects.toThrow("can't be restored");
        expect(await read(nginx('sites-available', 'site'))).toBe('v1');
    });
});
