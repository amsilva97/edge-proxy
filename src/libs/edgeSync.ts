import fs from 'fs/promises';
import path from 'path';
import { HttpHostMeta, HttpProxyType, Role, SnippetMeta, SslCertKeyMeta, SyncReport, SyncSection } from '@/types/types';
import { EdgeBlockData, EdgePrimitive } from './edgeDirective';
import { CERT_EXTS, FindUsedDirectiveValues, GetNginxDirs, KEY_EXT, NginxDirs, ParseNginxConfig } from './nginxConfig';
import { detectQuickHost } from './quickDetect';

/**
 * Rebuilds the app's data folder from what is actually in the nginx folder.
 * nginx is the source of truth: this only reads from nginx and only writes to the data folder.
 * Every host, certificate, snippet and role record is overwritten from nginx, and records nginx
 * no longer has are removed (the app keeps disabled hosts in sites-available and disabled
 * certificates in ssl-disabled/, so nothing lives only in the data folder). Each host's quick
 * type is detected from its config. auth.json, session.txt and other app files are never touched.
 */
export interface SyncOptions {
    nginxRoot: string;
    dataRoot: string;
    backupRoot: string;
    now?: Date;
    keepBackups?: number;
}

const DEFAULT_KEEP_BACKUPS = 20;
const PRIVATE_FILE_MODE = 0o600;
const PRIVATE_DIR_MODE = 0o700;
/** Editor and package-manager leftovers such as default.bak, home.bak-2026-11-02, site~ */
const BACKUP_FILE = /(\.(bak|orig|old|save|swp|tmp|dpkg-[a-z]+|ucf-[a-z]+)([-.].*)?|~)$/i;
/** "foo.disabled" in sites-available is the disabled site "foo". Other names (foo.conf) are kept as is so Enable writes the same file. */
const DISABLED_SUFFIX = /\.disabled$/;

interface HostSource { name: string; blocks: EdgeBlockData[]; isEnabled: boolean }
interface SslSource { name: string; certExt: string; cert: string; key: string; isEnabled: boolean }
interface FileSource { name: string; content: string }
interface Usage { ssl: Map<string, string[]>; snippet: Map<string, string[]>; role: Map<string, string[]> }

//#region fs helpers
async function readDirSafe(dir: string): Promise<string[]> {
    try {
        return (await fs.readdir(dir)).sort();
    } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return [];
        throw err;
    }
}

/** Reads a JSON file. Missing → null. Unreadable or invalid → null plus a warning (the file is left alone). */
async function readJsonSafe<T>(file: string, warnings: string[]): Promise<T | null> {
    try {
        return JSON.parse(await fs.readFile(file, 'utf8')) as T;
    } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
        warnings.push(`${file} could not be read (${errorCode(err)}) and was left as it is`);
        return null;
    }
}

async function isFile(file: string): Promise<boolean> {
    return fs.stat(file).then(s => s.isFile(), () => false);
}

/** Writes the file only when its content differs. Returns whether it changed. */
async function writeIfChanged(file: string, content: string, mode?: number): Promise<boolean> {
    const old = await fs.readFile(file, 'utf8').catch(() => null);
    if (old === content) return false;
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, mode ? { mode } : undefined);
    if (mode) await fs.chmod(file, mode);
    return true;
}

function toJson(value: unknown): string {
    return JSON.stringify(value, null, 2);
}

function errorCode(err: unknown): string {
    const e = err as NodeJS.ErrnoException;
    return e?.code ?? (e instanceof Error ? e.message : String(err));
}

/** Names of data records with the given extension ("" = every plain file, e.g. roles) */
async function dataNames(dir: string, ext: string): Promise<Set<string>> {
    const names = new Set<string>();
    for (const file of await readDirSafe(dir)) {
        if (file.startsWith('.') || BACKUP_FILE.test(file) || !file.endsWith(ext)) continue;
        if (!ext && !(await isFile(path.join(dir, file)))) continue;
        names.add(ext ? file.slice(0, -ext.length) : file);
    }
    return names;
}
//#endregion

//#region scan nginx (read only)
async function scanSslDir(dir: string, isEnabled: boolean): Promise<Map<string, SslSource>> {
    const files = new Set(await readDirSafe(dir));
    const ssls = new Map<string, SslSource>();
    for (const file of files) {
        if (!file.endsWith(KEY_EXT)) continue;
        const name = file.slice(0, -KEY_EXT.length);
        const certExt = CERT_EXTS.find(ext => files.has(name + ext));
        if (!certExt) continue;
        const [cert, key] = await Promise.all([
            fs.readFile(path.join(dir, name + certExt), 'utf8'),
            fs.readFile(path.join(dir, file), 'utf8'),
        ]);
        ssls.set(name, { name, certExt, cert, key, isEnabled });
    }
    return ssls;
}

/** Certificates in ssl/ (enabled) and ssl-disabled/ (disabled). A name in both counts as enabled. */
async function scanSsls(dirs: NginxDirs, warnings: string[]): Promise<Map<string, SslSource>> {
    const enabled = await scanSslDir(dirs.ssl, true);
    const disabled = await scanSslDir(dirs.sslDisabled, false);
    for (const name of disabled.keys()) {
        if (enabled.has(name)) warnings.push(`ssl-disabled/${name} is also in ssl/ and was skipped`);
    }
    return new Map([...disabled, ...enabled]);
}

async function scanHosts(dirs: NginxDirs, knownSsls: Record<string, string>, warnings: string[]): Promise<Map<string, HostSource>> {
    const hosts = new Map<string, HostSource>();
    const claimedFiles = new Set<string>();

    async function addSite(folder: string, file: string, isEnabled: boolean): Promise<void> {
        if (BACKUP_FILE.test(file)) return;
        const fullPath = path.join(folder, file);
        try {
            const realPath = await fs.realpath(fullPath);
            if (!isEnabled && claimedFiles.has(realPath)) return; // already counted through its sites-enabled link
            if (!(await isFile(realPath))) return;
            const name = isEnabled ? file : file.replace(DISABLED_SUFFIX, '');
            if (hosts.has(name)) {
                if (isEnabled) warnings.push(`sites-enabled/${file} has the same name as another enabled site and was skipped`);
                return;
            }
            claimedFiles.add(realPath);
            const config = await fs.readFile(realPath, 'utf8');
            hosts.set(name, { name, blocks: ParseNginxConfig(config, dirs.root, { knownSsls }), isEnabled });
        } catch (err: unknown) {
            warnings.push(`${path.basename(folder)}/${file} could not be read (${errorCode(err)})`);
        }
    }

    for (const file of await readDirSafe(dirs.sitesEnabled)) await addSite(dirs.sitesEnabled, file, true);
    for (const file of await readDirSafe(dirs.sitesAvailable)) await addSite(dirs.sitesAvailable, file, false);
    return hosts;
}

async function scanFiles(dir: string): Promise<Map<string, FileSource>> {
    const result = new Map<string, FileSource>();
    for (const file of await readDirSafe(dir)) {
        const fullPath = path.join(dir, file);
        if (BACKUP_FILE.test(file) || !(await isFile(fullPath))) continue;
        result.set(file, { name: file, content: await fs.readFile(fullPath, 'utf8') });
    }
    return result;
}

/** Certificate extension of every ssl nginx holds (enabled or disabled) */
function knownSslExts(sources: Map<string, SslSource>): Record<string, string> {
    return Object.fromEntries([...sources.values()].map(s => [s.name, s.certExt]));
}
//#endregion

//#region usage
function collectUsage(hosts: Map<string, EdgeBlockData[]>, known: Record<'ssl' | 'snippet' | 'role', Set<string>>, warnings: string[]): Usage {
    const usage: Usage = { ssl: new Map(), snippet: new Map(), role: new Map() };
    for (const [hostName, blocks] of hosts) {
        for (const kind of ['ssl', 'snippet', 'role'] as const) {
            const used = FindUsedDirectiveValues(blocks, kind as EdgePrimitive);
            for (const missing of used.filter(name => !known[kind].has(name))) {
                warnings.push(`${hostName} uses ${kind} "${missing}", which no longer exists`);
            }
            usage[kind].set(hostName, used.filter(name => known[kind].has(name)));
        }
    }
    return usage;
}

function attachedTo(usage: Map<string, string[]>, name: string): string[] {
    return [...usage].filter(([, names]) => names.includes(name)).map(([host]) => host).sort();
}

function newSection(): SyncSection {
    return { added: [], changed: [], removed: [], total: 0 };
}
//#endregion

//#region write data
type HostPlan = { blocks: EdgeBlockData[]; isEnabled: boolean; isNew: boolean };

/** Every host nginx holds; the app's records are overwritten from it. */
async function planHosts(dataDir: string, sources: Map<string, HostSource>): Promise<Map<string, HostPlan>> {
    const jsonNames = await dataNames(dataDir, '.json');
    return new Map([...sources.values()].map(source => [source.name, {
        blocks: source.blocks, isEnabled: source.isEnabled, isNew: !jsonNames.has(source.name),
    }]));
}

/** Type and quick setup from the config: a quick type when one reproduces it, otherwise Advanced. */
function hostType(blocks: EdgeBlockData[]): Pick<HttpHostMeta, 'type' | 'quickSetup'> {
    const detected = detectQuickHost(blocks);
    return detected ?? { type: HttpProxyType.Advanced, quickSetup: {} };
}

async function syncHosts(dataDir: string, plans: Map<string, HostPlan>, usage: Usage, report: SyncSection, warnings: string[]): Promise<void> {
    for (const [name, h] of plans) {
        const old = await readJsonSafe<Partial<HttpHostMeta>>(path.join(dataDir, `${name}.meta`), warnings) ?? {};
        const meta = {
            ...old,
            label: name,
            isEnabled: h.isEnabled,
            ...hostType(h.blocks),
            usedSsls: usage.ssl.get(name) ?? [],
            usedSnippets: usage.snippet.get(name) ?? [],
            usedRoles: usage.role.get(name) ?? [],
        };
        const jsonChanged = await writeIfChanged(path.join(dataDir, `${name}.json`), toJson(h.blocks));
        const metaChanged = await writeIfChanged(path.join(dataDir, `${name}.meta`), toJson(meta));
        if (h.isNew) report.added.push(name);
        else if (jsonChanged || metaChanged) report.changed.push(name);
    }
    await removeOrphans(dataDir, ['.json', '.meta'], plans, report);
    report.total = plans.size;
}

/** Removes data records (every given extension) whose name nginx no longer has. */
async function removeOrphans(dataDir: string, exts: string[], keep: Map<string, unknown>, report: SyncSection): Promise<void> {
    const names = new Set<string>();
    for (const ext of exts) for (const name of await dataNames(dataDir, ext)) names.add(name);
    for (const name of names) {
        if (keep.has(name)) continue;
        for (const ext of exts) await fs.rm(path.join(dataDir, name + ext), { force: true });
        report.removed.push(name);
    }
}

async function syncSsls(dataDir: string, sources: Map<string, SslSource>, usage: Usage, report: SyncSection, warnings: string[]): Promise<void> {
    const jsonNames = await dataNames(dataDir, '.json');
    for (const s of sources.values()) {
        const old = await readJsonSafe<Partial<SslCertKeyMeta>>(path.join(dataDir, `${s.name}.meta`), warnings) ?? {};
        const meta = { ...old, label: s.name, isEnabled: s.isEnabled, certExt: s.certExt, attachedTo: attachedTo(usage.ssl, s.name) };
        const content = toJson({ label: s.name, cert: s.cert, key: s.key });
        const jsonChanged = await writeIfChanged(path.join(dataDir, `${s.name}.json`), content, PRIVATE_FILE_MODE);
        const metaChanged = await writeIfChanged(path.join(dataDir, `${s.name}.meta`), toJson(meta));
        if (!jsonNames.has(s.name)) report.added.push(s.name);
        else if (jsonChanged || metaChanged) report.changed.push(s.name);
    }
    await removeOrphans(dataDir, ['.json', '.meta'], sources, report);
    report.total = sources.size;
}

async function syncSnippets(dataDir: string, sources: Map<string, FileSource>, usage: Usage, nginxRoot: string,
    knownSsls: Record<string, string>, report: SyncSection, warnings: string[]): Promise<void> {
    const jsonNames = await dataNames(dataDir, '.json');
    for (const s of sources.values()) {
        const old = await readJsonSafe<Partial<SnippetMeta>>(path.join(dataDir, `${s.name}.meta`), warnings) ?? {};
        const meta = { ...old, label: s.name, attachedTo: attachedTo(usage.snippet, s.name) };
        const jsonChanged = await writeIfChanged(path.join(dataDir, `${s.name}.json`), toJson(ParseNginxConfig(s.content, nginxRoot, { knownSsls })));
        const metaChanged = await writeIfChanged(path.join(dataDir, `${s.name}.meta`), toJson(meta));
        if (!jsonNames.has(s.name)) report.added.push(s.name);
        else if (jsonChanged || metaChanged) report.changed.push(s.name);
    }
    // the app always writes snippets to nginx, so a snippet missing there is stale
    await removeOrphans(dataDir, ['.json', '.meta'], sources, report);
    report.total = sources.size;
}

function parseHtpasswd(content: string): { user: string; hash: string | null }[] {
    return content.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => {
        const i = l.indexOf(':');
        return i < 0 ? { user: l, hash: null } : { user: l.slice(0, i), hash: l.slice(i + 1) };
    });
}

/**
 * Roles from htpasswd files. A file "admins" listing alice and bob becomes role admins (pass = its own line)
 * inherited by roles alice and bob, which are created with their hashes so rewriting the file keeps every user.
 */
function rolesFromFiles(sources: Map<string, FileSource>): Map<string, Role> {
    const roles = new Map<string, Role>();
    const ensure = (name: string, pass: string | null) => {
        const role = roles.get(name);
        if (!role) roles.set(name, { name, pass, inheritedBy: [], attachedTo: [] });
        else if (!role.pass && pass) roles.set(name, { ...role, pass });
    };
    for (const source of sources.values()) {
        const users = parseHtpasswd(source.content);
        ensure(source.name, users.find(u => u.user === source.name)?.hash ?? null);
        const members = users.filter(u => u.user !== source.name);
        for (const member of members) ensure(member.user, member.hash);
        const role = roles.get(source.name)!;
        roles.set(source.name, { ...role, inheritedBy: members.map(m => m.user) });
    }
    return roles;
}

/** The htpasswd lines the app writes for a role: itself and every role that inherits it, when they have a password. */
function htpasswdLines(name: string, roles: Map<string, Role>): string[] {
    const members = new Set([name]);
    const queue = [name];
    while (queue.length > 0) {
        for (const next of roles.get(queue.shift()!)?.inheritedBy ?? []) {
            if (!members.has(next)) { members.add(next); queue.push(next); }
        }
    }
    return [...members].map(m => roles.get(m)).filter((r): r is Role => !!r?.pass).map(r => `${r.name}:${r.pass}`).sort();
}

function fileLines(source: FileSource): string[] {
    return parseHtpasswd(source.content).filter(u => u.hash).map(u => `${u.user}:${u.hash}`).sort();
}

/**
 * Roles nginx's htpasswd files describe. An app record is kept when it produces exactly that role's
 * file (it can hold groupings the file alone can't show, e.g. a role without a password in between);
 * otherwise the file wins.
 */
async function planRoles(dataDir: string, sources: Map<string, FileSource>, warnings: string[]): Promise<Map<string, Role>> {
    const plan = rolesFromFiles(sources);
    const stored = new Map<string, Role>();
    for (const name of await dataNames(dataDir, '')) {
        const role = await readJsonSafe<Role>(path.join(dataDir, name), warnings);
        if (role) stored.set(name, { ...role, name, inheritedBy: role.inheritedBy ?? [] });
    }
    const keep = (name: string) => {
        const role = stored.get(name);
        if (!role || plan.get(name) === role) return;
        plan.set(name, role);
        role.inheritedBy.forEach(keep);
    };
    for (const source of sources.values()) {
        if (toJson(htpasswdLines(source.name, stored)) === toJson(fileLines(source))) keep(source.name);
    }
    return plan;
}

async function syncRoles(dataDir: string, plans: Map<string, Role>, usage: Usage, report: SyncSection): Promise<void> {
    const existing = await dataNames(dataDir, '');
    for (const [name, role] of plans) {
        const changed = await writeIfChanged(path.join(dataDir, name), toJson({ ...role, attachedTo: attachedTo(usage.role, name) }));
        if (!existing.has(name)) report.added.push(name);
        else if (changed) report.changed.push(name);
    }
    await removeOrphans(dataDir, [''], plans, report);
    report.total = plans.size;
}
//#endregion

//#region backup
function backupStamp(now: Date): string {
    return now.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

/** Copies the data folder (which holds ssl keys and password hashes) into a private backup folder */
async function backupData(options: SyncOptions): Promise<string | null> {
    const hasData = await fs.stat(options.dataRoot).then(s => s.isDirectory(), () => false);
    if (!hasData) return null;
    await fs.mkdir(options.backupRoot, { recursive: true, mode: PRIVATE_DIR_MODE });
    await fs.chmod(options.backupRoot, PRIVATE_DIR_MODE);
    const base = path.join(options.backupRoot, `sync-${backupStamp(options.now ?? new Date())}`);
    let dest = base;
    for (let i = 1; await fs.access(dest).then(() => true, () => false); i++) dest = `${base}-${i}`;
    await fs.cp(options.dataRoot, dest, { recursive: true });
    await fs.chmod(dest, PRIVATE_DIR_MODE);

    const keep = options.keepBackups ?? DEFAULT_KEEP_BACKUPS;
    const backups = (await readDirSafe(options.backupRoot)).filter(f => f.startsWith('sync-'));
    for (const old of backups.slice(0, Math.max(0, backups.length - keep))) {
        await fs.rm(path.join(options.backupRoot, old), { recursive: true, force: true });
    }
    return dest;
}
//#endregion

export async function SyncDataFromNginxAsync(options: SyncOptions): Promise<SyncReport> {
    const dirs = GetNginxDirs(options.nginxRoot);
    const data = {
        hosts: path.join(options.dataRoot, 'http-hosts'),
        ssl: path.join(options.dataRoot, 'ssl'),
        snippets: path.join(options.dataRoot, 'snippets'),
        roles: path.join(options.dataRoot, 'roles'),
    };
    const warnings: string[] = [];
    const report: SyncReport = {
        hosts: newSection(), ssls: newSection(), snippets: newSection(), roles: newSection(), warnings, backupPath: null,
    };

    // read and plan everything first, so a problem reading nginx stops the sync before anything is written
    const sslSources = await scanSsls(dirs, warnings);
    const knownSsls = knownSslExts(sslSources);
    const hostSources = await scanHosts(dirs, knownSsls, warnings);
    const snippetSources = await scanFiles(dirs.snippets);
    const roleSources = await scanFiles(dirs.roles);
    const hostPlans = await planHosts(data.hosts, hostSources);
    const rolePlans = await planRoles(data.roles, roleSources, warnings);
    const known = { ssl: new Set(Object.keys(knownSsls)), snippet: new Set(snippetSources.keys()), role: new Set(rolePlans.keys()) };
    const usage = collectUsage(new Map([...hostPlans].map(([name, h]) => [name, h.blocks])), known, warnings);
    if (hostPlans.size === 0) warnings.push('No sites were found in sites-enabled or sites-available');

    report.backupPath = await backupData(options);
    await syncHosts(data.hosts, hostPlans, usage, report.hosts, warnings);
    await syncSsls(data.ssl, sslSources, usage, report.ssls, warnings);
    await syncSnippets(data.snippets, snippetSources, usage, options.nginxRoot, knownSsls, report.snippets, warnings);
    await syncRoles(data.roles, rolePlans, usage, report.roles);
    for (const section of [report.hosts, report.ssls, report.snippets, report.roles]) {
        section.added.sort(); section.changed.sort(); section.removed.sort();
    }
    return report;
}
