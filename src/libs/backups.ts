import fs from 'fs/promises';
import path from 'path';

/**
 * Backups of the nginx folder and the app's data folder, kept side by side in the backup folder:
 *   manual_backup_<time>/   made with the Back up button in Settings
 *   sync_backup_<time>/     made by Sync before it rewrites the data folder
 *   restore_backup_<time>/  made by a restore before it replaces anything, so a restore can be undone
 * Each holds nginx/ (a copy of the nginx folder) and data/ (a copy of the data folder, without the
 * login session). Nothing removes backups on its own: they stay until deleted in Settings.
 * Older Sync backups named sync-<time> hold only the data folder; they are listed and can be
 * deleted, but not restored.
 */
export type BackupKind = 'manual' | 'sync' | 'restore';

export interface BackupRoots {
    nginxRoot: string;
    dataRoot: string;
    backupRoot: string;
}

export interface BackupInfo {
    name: string;
    kind: BackupKind | 'legacy';
    createdAt: string;
    sizeBytes: number;
    isRestorable: boolean;
}

const PRIVATE_DIR_MODE = 0o700;
const NGINX_DIR = 'nginx';
const DATA_DIR = 'data';
/** Never copied into a backup: the login session token. */
const SKIP_IN_BACKUP = new Set(['session.txt']);
/** Kept as they are by a restore: the login, its session and the app's settings. */
const KEEP_ON_RESTORE = new Set(['auth.json', 'session.txt', 'settings.json']);
const BACKUP_NAME = /^(manual|sync|restore)_backup_(\d{8}T\d{6}Z)(-\d+)?$/;
const LEGACY_NAME = /^sync-(\d{8}T\d{6}Z)(-\d+)?$/;

export function backupStamp(now: Date): string {
    return now.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

/** 20261128T200000Z → 2026-11-28T20:00:00Z */
function stampToIso(stamp: string): string {
    return `${stamp.slice(0, 4)}-${stamp.slice(4, 6)}-${stamp.slice(6, 8)}T${stamp.slice(9, 11)}:${stamp.slice(11, 13)}:${stamp.slice(13, 15)}Z`;
}

function parseBackupName(name: string): Pick<BackupInfo, 'kind' | 'createdAt'> | null {
    const current = BACKUP_NAME.exec(name);
    if (current) return { kind: current[1] as BackupKind, createdAt: stampToIso(current[2]) };
    const legacy = LEGACY_NAME.exec(name);
    if (legacy) return { kind: 'legacy', createdAt: stampToIso(legacy[1]) };
    return null;
}

async function isDir(dir: string): Promise<boolean> {
    return fs.stat(dir).then(s => s.isDirectory(), () => false);
}

async function pathExists(file: string): Promise<boolean> {
    return fs.lstat(file).then(() => true, () => false);
}

async function sizeOf(target: string): Promise<number> {
    const stat = await fs.lstat(target).catch(() => null);
    if (!stat) return 0;
    if (!stat.isDirectory()) return stat.size;
    const entries = await fs.readdir(target);
    const sizes = await Promise.all(entries.map(e => sizeOf(path.join(target, e))));
    return sizes.reduce((a, b) => a + b, 0);
}

/** Copies a folder as it is: links stay links pointing where they pointed (sites-enabled → sites-available). */
async function copyDir(from: string, to: string, skip: Set<string> = new Set()): Promise<void> {
    await fs.cp(from, to, {
        recursive: true,
        verbatimSymlinks: true,
        filter: src => !skip.has(path.relative(from, src)),
    });
}

/** Removes everything inside `dir` except the top-level names in `keep`. */
async function emptyDir(dir: string, keep: Set<string> = new Set()): Promise<void> {
    if (!(await isDir(dir))) return;
    for (const entry of await fs.readdir(dir)) {
        if (!keep.has(entry)) await fs.rm(path.join(dir, entry), { recursive: true, force: true });
    }
}

/** A backup's folder, after checking the name is one of ours (so it can't point outside the backup folder). */
function backupDir(backupRoot: string, name: string): string {
    if (!parseBackupName(name)) throw new Error(`Unknown backup: ${JSON.stringify(name)}`);
    return path.join(backupRoot, name);
}

/** Copies the nginx and data folders into a new backup. Returns its name, or null when there is nothing to copy. */
export async function createBackupAsync(roots: BackupRoots, kind: BackupKind, now: Date = new Date()): Promise<string | null> {
    const hasNginx = await isDir(roots.nginxRoot);
    const hasData = await isDir(roots.dataRoot);
    if (!hasNginx && !hasData) return null;

    await fs.mkdir(roots.backupRoot, { recursive: true, mode: PRIVATE_DIR_MODE });
    await fs.chmod(roots.backupRoot, PRIVATE_DIR_MODE);
    const base = `${kind}_backup_${backupStamp(now)}`;
    let name = base;
    for (let i = 1; await pathExists(path.join(roots.backupRoot, name)); i++) name = `${base}-${i}`;
    const dest = path.join(roots.backupRoot, name);

    await fs.mkdir(dest, { mode: PRIVATE_DIR_MODE });
    await fs.chmod(dest, PRIVATE_DIR_MODE);
    if (hasNginx) await copyDir(roots.nginxRoot, path.join(dest, NGINX_DIR));
    if (hasData) await copyDir(roots.dataRoot, path.join(dest, DATA_DIR), SKIP_IN_BACKUP);
    return name;
}

/** Every backup in the backup folder, newest first. */
export async function listBackupsAsync(backupRoot: string): Promise<BackupInfo[]> {
    const names = await fs.readdir(backupRoot).catch(() => [] as string[]);
    const found = await Promise.all(names.map(async (name): Promise<BackupInfo | null> => {
        const parsed = parseBackupName(name);
        const dir = path.join(backupRoot, name);
        if (!parsed || !(await isDir(dir))) return null;
        const isRestorable = parsed.kind !== 'legacy' && await isDir(path.join(dir, NGINX_DIR));
        return { name, ...parsed, sizeBytes: await sizeOf(dir), isRestorable };
    }));
    return found
        .filter((b): b is BackupInfo => b !== null)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

export async function deleteBackupAsync(backupRoot: string, name: string): Promise<void> {
    const dir = backupDir(backupRoot, name);
    if (!(await isDir(dir))) throw new Error(`${name} no longer exists`);
    await fs.rm(dir, { recursive: true, force: true });
}

/**
 * Puts the nginx and data folders back the way the backup has them. A restore_backup of the
 * current state is made first and its name returned. The login, session and settings are kept.
 */
export async function restoreBackupAsync(roots: BackupRoots, name: string, now: Date = new Date()): Promise<string | null> {
    const dir = backupDir(roots.backupRoot, name);
    const nginxCopy = path.join(dir, NGINX_DIR);
    const dataCopy = path.join(dir, DATA_DIR);
    if (!(await isDir(nginxCopy))) throw new Error(`${name} has no nginx folder, so it can't be restored`);

    const safetyName = await createBackupAsync(roots, 'restore', now);

    await fs.mkdir(roots.nginxRoot, { recursive: true });
    await emptyDir(roots.nginxRoot);
    await copyDir(nginxCopy, roots.nginxRoot);

    if (await isDir(dataCopy)) {
        await fs.mkdir(roots.dataRoot, { recursive: true });
        await emptyDir(roots.dataRoot, KEEP_ON_RESTORE);
        await copyDir(dataCopy, roots.dataRoot, KEEP_ON_RESTORE);
    }
    return safetyName;
}
