'use server';
import * as NginxActions from './nginx.actions';
import path from "path";
import fs from 'fs/promises';
import bcrypt from 'bcryptjs';
import { HttpHost, HttpHostMeta, HttpProxyType, Role, Snippet, SnippetMeta, SslCertKey, SslCertKeyMeta, SyncReport } from "@/types/types";
import { AppEnv } from "./appEnv";
import { EdgeBlockData } from "./edgeDirective";
import { BuildNginxConfig, BuildOptions, DEFAULT_CERT_EXT, FindUsedDirectiveValues, ParseNginxConfig } from "./nginxConfig";
import { SyncDataFromNginxAsync } from "./edgeSync";
import { buildLoadbalancerBase, buildProxyBase, buildRedirectBase, buildStaticBase, stripScheme } from "./quickBuilders";
import { checkSession } from "./auth.actions";

const DATA_ROOT = 'data';
const DATA_BACKUP_ROOT = 'data-backups';

namespace DataPaths {
    const Root = DATA_ROOT;
    export const HttpHosts = path.join(Root, 'http-hosts');
    export const Snippets = path.join(Root, 'snippets');
    export const SslCertKeys = path.join(Root, 'ssl');
    export const Roles = path.join(Root, 'roles')
}

// nginx holds a copy of everything, so Sync can rebuild the data folder from it:
//   hosts         every host is a file in sites-available; enabled ones are linked from sites-enabled
//   certificates  enabled ones in ssl/, disabled ones in ssl-disabled/
namespace NginxPaths {
    const Root = AppEnv.nginxBasePath;
    export const HttpHosts = path.join(Root, 'sites-enabled');
    export const HttpHostsAvailable = path.join(Root, 'sites-available');
    export const Snippets = path.join(Root, 'snippets');
    export const SslCertKeys = path.join(Root, 'ssl');
    export const SslCertKeysDisabled = path.join(Root, 'ssl-disabled');
    export const Roles = path.join(Root, 'roles')
}

const DISABLED_SITE_SUFFIX = '.disabled';
const PRIVATE_FILE_MODE = 0o600;

/** Names become file names in nginx and data folders, so they must not hold a path. */
function assertSafeName(name: string): void {
    if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name)) throw new Error(`Invalid name: ${JSON.stringify(name)}`);
}

/** True when `err` says `dir` itself does not exist (Node may report the path relative or absolute). */
function isMissingDir(err: unknown, dir: string): boolean {
    const e = err as NodeJS.ErrnoException;
    return e?.code === 'ENOENT' && !!e.path && path.resolve(e.path) === path.resolve(dir);
}

async function removeIfExists(file: string): Promise<void> {
    await fs.rm(file, { force: true });
}

/** Symlinks the file; where symlinks aren't allowed (Windows without admin rights) it copies it instead. */
async function LinkFileAsync(target: string, linkPath: string): Promise<void> {
    try {
        await fs.symlink(target, linkPath);
    } catch (err: unknown) {
        if ((err as NodeJS.ErrnoException)?.code !== 'EPERM') throw err;
        await fs.copyFile(target, linkPath);
    }
}

//#region HttpHost
export async function GetHttpHostAsync(httpHostName: string): Promise<HttpHost> {
    const httpHostPath: string = path.join(DataPaths.HttpHosts, `${httpHostName}.json`);
    const httpHostContent: string = await fs.readFile(httpHostPath, 'utf8');
    const httpHost: HttpHost = JSON.parse(httpHostContent);
    return httpHost;
}

export async function SaveHttpHostAsync(httpHostName: string, httpHost: HttpHost): Promise<HttpHostMeta> {
    assertSafeName(httpHostName);
    const httpHostPath: string = path.join(DataPaths.HttpHosts, `${httpHostName}.json`);
    const oldHttpHostMeta = await TryGetHttpHostMetaAsync(httpHostName);
    const oldUsedSsls = oldHttpHostMeta?.usedSsls ?? []
    const newUsedSsls = FindUsedDirectiveValues(httpHost, 'ssl')
    const oldUsedSnippets = oldHttpHostMeta?.usedSnippets ?? []
    const newUsedSnippets = FindUsedDirectiveValues(httpHost, 'snippet')
    const oldRoles = oldHttpHostMeta?.usedRoles ?? []
    const newRoles = FindUsedDirectiveValues(httpHost, 'role')

    // Save HttpHost
    await fs.mkdir(path.dirname(httpHostPath), { recursive: true });
    await fs.writeFile(httpHostPath, JSON.stringify(httpHost, null, 2));
    await SaveHttpHostMetaAsync(httpHostName, {
        label: httpHostName,
        usedSsls: newUsedSsls,
        usedSnippets: newUsedSnippets,
        usedRoles: newRoles
        // type: // We dont set this because it will override previous type
    });

    // Update the nginx copy (sites-available always; the sites-enabled link only when enabled)
    if (oldHttpHostMeta.isEnabled) {
        await EnableHttpHostAsync(httpHostName)
    } else {
        await WriteAvailableHttpHostAsync(httpHostName)
    }

    // Update Attachments
    for (const oldUsedSsl of oldUsedSsls) await DetachSslCertKeyToHost(oldUsedSsl, httpHostName)
    for (const newUsedSsl of newUsedSsls) await AttachSslCertKeyToHost(newUsedSsl, httpHostName)
    for (const oldUsedSnippet of oldUsedSnippets) await DetachSnippetFromHost(oldUsedSnippet, httpHostName)
    for (const newUsedSnippet of newUsedSnippets) await AttachSnippetToHost(newUsedSnippet, httpHostName)
    for (const oldRole of oldRoles) await DetachRoleFromHost(oldRole, httpHostName)
    for (const newRole of newRoles) await AttachRoleToHost(newRole, httpHostName)
    return await GetHttpHostMetaAsync(httpHostName)
}

export async function DeleteHttpHostAsync(httpHostName: string): Promise<void> {
    assertSafeName(httpHostName);
    await removeIfExists(path.join(NginxPaths.HttpHosts, httpHostName));
    await removeIfExists(path.join(NginxPaths.HttpHostsAvailable, httpHostName));
    await removeIfExists(path.join(NginxPaths.HttpHostsAvailable, httpHostName + DISABLED_SITE_SUFFIX));
    await removeIfExists(path.join(DataPaths.HttpHosts, `${httpHostName}.json`));
    await removeIfExists(path.join(DataPaths.HttpHosts, `${httpHostName}.meta`));
    await NginxActions.ReloadNginxAsync().catch(() => {});
}

/** Writes the host's config to sites-available/<name> (the copy nginx keeps whether or not it is enabled). */
async function WriteAvailableHttpHostAsync(httpHostName: string): Promise<string> {
    const httpHost: HttpHost = await GetHttpHostAsync(httpHostName);
    const availablePath = path.join(NginxPaths.HttpHostsAvailable, httpHostName);
    await fs.mkdir(NginxPaths.HttpHostsAvailable, { recursive: true });
    await fs.writeFile(availablePath, BuildNginxConfig(httpHost, await GetBuildOptionsAsync()));
    // an older "<name>.disabled" copy would be read by Sync as the same host
    await removeIfExists(path.join(NginxPaths.HttpHostsAvailable, httpHostName + DISABLED_SITE_SUFFIX));
    return availablePath;
}

export async function EnableHttpHostAsync(httpHostName: string): Promise<HttpHostMeta> {
    assertSafeName(httpHostName);
    const availablePath = await WriteAvailableHttpHostAsync(httpHostName);
    const enabledPath = path.join(NginxPaths.HttpHosts, httpHostName);
    await fs.mkdir(NginxPaths.HttpHosts, { recursive: true });
    // replaces an older plain file or link; the content now lives in sites-available
    await removeIfExists(enabledPath);
    await LinkFileAsync(path.resolve(availablePath), enabledPath);
    await SaveHttpHostMetaAsync(httpHostName, { isEnabled: true });
    await NginxActions.ReloadNginxAsync().catch(() => {});
    return await GetHttpHostMetaAsync(httpHostName);
}

/** Removes the sites-enabled link only; the config stays in sites-available. */
export async function DisabledHttpHostAsync(httpHostName: string): Promise<HttpHostMeta> {
    assertSafeName(httpHostName);
    await WriteAvailableHttpHostAsync(httpHostName);
    await removeIfExists(path.join(NginxPaths.HttpHosts, httpHostName));
    await SaveHttpHostMetaAsync(httpHostName, { isEnabled: false });
    await NginxActions.ReloadNginxAsync().catch(() => {});
    return await GetHttpHostMetaAsync(httpHostName);
}

export async function GetHttpHostMetaListAsync(): Promise<HttpHostMeta[]> {
    try {
        return await Promise.all(
            (await fs.readdir(DataPaths.HttpHosts))
                .filter((f: string) => f.endsWith('.json'))
                .map((f: string) => GetHttpHostMetaAsync(f.slice(0, -5)))
        );
    } catch (err: any) {
        if (isMissingDir(err, DataPaths.HttpHosts)) return []
        throw err
    }
}

export async function GetHttpHostMetaAsync(httpHostName: string): Promise<HttpHostMeta> {
    const httpHostMetaPath: string = path.join(DataPaths.HttpHosts, `${httpHostName}.meta`);
    const httpHostMetaContent: string = await fs.readFile(httpHostMetaPath, 'utf8');
    const httpHostMeta: HttpHostMeta = JSON.parse(httpHostMetaContent);
    return httpHostMeta;
}

export async function TryGetHttpHostMetaAsync(httpHostName: string): Promise<HttpHostMeta> {
    try {
        return await GetHttpHostMetaAsync(httpHostName)
    } catch (err: any) {
        if (err?.code == 'ENOENT') return {} as HttpHostMeta
        throw err
    }
}

export async function FindOrphanHttpHost(): Promise<string[]> {
    try {
        const nginxFiles = await fs.readdir(NginxPaths.HttpHosts);
        const dataFiles = new Set(
            (await fs.readdir(DataPaths.HttpHosts).catch(() => [] as string[]))
                .filter((f: string) => f.endsWith('.json'))
                .map((f: string) => f.slice(0, -5))
        );
        // compare by base name so files like "myhost.conf" match data entry "myhost"
        return nginxFiles.filter(f => !dataFiles.has(path.parse(f).name));
    } catch (err: any) {
        if (err?.code === 'ENOENT') return [];
        throw err;
    }
}

export async function ImportOrphanHttpHost(httpHostFileName: string): Promise<HttpHostMeta> {
    // strip extension (.conf etc.) to get the canonical host name used for data storage
    const httpHostName = path.parse(httpHostFileName).name;
    assertSafeName(httpHostFileName);
    assertSafeName(httpHostName);

    const dataPath = path.join(DataPaths.HttpHosts, `${httpHostName}.json`);
    const isOrphaned = await fs.access(dataPath).then(() => false).catch(() => true);
    if (!isOrphaned) throw new Error(`${httpHostName} already exists`);

    const nginxFilePath = path.join(NginxPaths.HttpHosts, httpHostFileName);
    const nginxConfig = await fs.readFile(nginxFilePath, 'utf8');
    const { certExts } = await GetBuildOptionsAsync();
    const httpHost: HttpHost = ParseNginxConfig(nginxConfig, AppEnv.nginxBasePath, { knownSsls: certExts });

    // Remove the original file when it has an extension — EnableHttpHostAsync will
    // write the canonical extensionless version, so this prevents leftover .conf files
    if (httpHostFileName !== httpHostName) {
        await fs.rm(nginxFilePath, { force: true });
    }

    await SaveHttpHostAsync(httpHostName, httpHost);
    return await EnableHttpHostAsync(httpHostName);
}

export async function ImportRawHttpHostAsync(httpHostName: string, rawNginxConfig: string): Promise<HttpHostMeta> {
    assertSafeName(httpHostName);
    const dataPath = path.join(DataPaths.HttpHosts, `${httpHostName}.json`);
    const isManaged = await fs.access(dataPath).then(() => true).catch(() => false);
    if (isManaged) throw new Error(`${httpHostName} already exists`);

    const nginxFilePath = path.join(NginxPaths.HttpHosts, httpHostName);
    await fs.mkdir(path.dirname(nginxFilePath), { recursive: true });
    await fs.writeFile(nginxFilePath, rawNginxConfig, 'utf8');
    return ImportOrphanHttpHost(httpHostName);
}

async function SaveHttpHostMetaAsync(httpHostName: string, httpHostMeta: Partial<HttpHostMeta>): Promise<HttpHostMeta> {
    const httpHostMetaPath: string = path.join(DataPaths.HttpHosts, `${httpHostName}.meta`);
    const oldData = await TryGetHttpHostMetaAsync(httpHostName);
    const newData = {
        ...oldData,
        ...httpHostMeta
    }
    await fs.writeFile(httpHostMetaPath, JSON.stringify(newData, null, 2));
    return newData
}

//#endregion

//#region HttpHost Quick Host
export async function SaveHttpProxyHostAsync(httpHostName: string, source: string,
    destination: string, sslCertKeyName: string | null, accessRole: string | null): Promise<HttpHostMeta> {
    const normalizedDestination = stripScheme(destination);
    const httpHost = buildProxyBase(source, normalizedDestination, sslCertKeyName, accessRole);

    await SaveHttpHostAsync(httpHostName, httpHost)
    return await SaveHttpHostMetaAsync(httpHostName, {
        type: HttpProxyType.Proxy,
        quickSetup: {
            source: source,
            destination: normalizedDestination,
            ssl: sslCertKeyName,
            accessRole: accessRole
        }
    })
}

export async function SaveHttpLoadbalancerHostAsync(httpHostName: string, source: string,
    serverList: string[], sslCertKeyName: string | null, accessRole: string | null): Promise<HttpHostMeta> {
    const httpHost = buildLoadbalancerBase(source, serverList, sslCertKeyName, accessRole);
    await SaveHttpHostAsync(httpHostName, httpHost)
    return await SaveHttpHostMetaAsync(httpHostName, {
        type: HttpProxyType.Loadbalancer,
        quickSetup: {
            source: source,
            servers: serverList.join(','),
            ssl: sslCertKeyName,
            accessRole: accessRole
        }
    })
}

export async function SaveHttpRedirectHostAsync(httpHostName: string, source: string,
    destination: string, isPermanent: boolean): Promise<HttpHostMeta> {
    const normalizedDestination = stripScheme(destination)
    const httpHost = buildRedirectBase(source, normalizedDestination, isPermanent)
    await SaveHttpHostAsync(httpHostName, httpHost)
    return await SaveHttpHostMetaAsync(httpHostName, {
        type: HttpProxyType.Redirect,
        quickSetup: {
            source,
            destination: normalizedDestination,
            isPermanent: String(isPermanent)
        }
    })
}

export async function SaveHttpStaticHostAsync(httpHostName: string, source: string,
    pathToFile: string, isSpa: boolean, sslCertKeyName: string | null, accessRole: string | null): Promise<HttpHostMeta> {
    const httpHost = buildStaticBase(source, pathToFile, isSpa, sslCertKeyName, accessRole);
    await SaveHttpHostAsync(httpHostName, httpHost)
    return await SaveHttpHostMetaAsync(httpHostName, {
        type: HttpProxyType.Static,
        quickSetup: {
            source,
            pathToFile,
            isSpa: String(isSpa),
            ssl: sslCertKeyName,
            accessRole
        }
    })
}
//#endregion

//#region SslCertKey
export async function GetSslCertKeyMetaListAsync(): Promise<SslCertKeyMeta[]> {
    try {
        return await Promise.all(
            (await fs.readdir(DataPaths.SslCertKeys))
                .filter((f: string) => f.endsWith('.json'))
                .map((f: string) => GetSslCertKeyMetaAsync(f.slice(0, -5)))
        );
    } catch (err: any) {
        if (isMissingDir(err, DataPaths.SslCertKeys)) return []
        throw err
    }
}

export async function GetSslCertKeyAsync(sslCertKeyName: string): Promise<SslCertKey> {
    const sslCertKeyPath: string = path.join(DataPaths.SslCertKeys, `${sslCertKeyName}.json`);
    const sslCertKeyContent: string = await fs.readFile(sslCertKeyPath, 'utf8');
    const sslCertKey: SslCertKey = JSON.parse(sslCertKeyContent);
    return sslCertKey;
}

export async function SaveSslCertKeyAsync(sslCertKeyName: string, sslCertKey: SslCertKey): Promise<void> {
    assertSafeName(sslCertKeyName);
    const sslCertKeyPath: string = path.join(DataPaths.SslCertKeys, `${sslCertKeyName}.json`);
    await fs.mkdir(path.dirname(sslCertKeyPath), { recursive: true });
    await fs.writeFile(sslCertKeyPath, JSON.stringify(sslCertKey, null, 2));
    await SaveSslCertKeyMetaAsync(sslCertKeyName, { label: sslCertKeyName });
    // keep the nginx copy current: ssl/ when enabled, ssl-disabled/ otherwise (new certs start disabled)
    if ((await TryGetSslCertKeyMetaAsync(sslCertKeyName)).isEnabled) {
        await PlaceSslCertKeyAsync(sslCertKeyName, NginxPaths.SslCertKeys, NginxPaths.SslCertKeysDisabled);
        await NginxActions.ReloadNginxAsync().catch(() => {});
    } else {
        await PlaceSslCertKeyAsync(sslCertKeyName, NginxPaths.SslCertKeysDisabled, NginxPaths.SslCertKeys);
    }
}

export async function DeleteSslCertKeyAsync(sslCertKeyName: string): Promise<void> {
    assertSafeName(sslCertKeyName);
    for (const dir of [NginxPaths.SslCertKeys, NginxPaths.SslCertKeysDisabled]) {
        for (const file of await GetSslFilePathsAsync(sslCertKeyName, dir)) await removeIfExists(file);
    }
    await removeIfExists(path.join(DataPaths.SslCertKeys, `${sslCertKeyName}.json`));
    await removeIfExists(path.join(DataPaths.SslCertKeys, `${sslCertKeyName}.meta`));
    await NginxActions.ReloadNginxAsync().catch(() => {});
}

/** [cert, key] paths of a certificate inside the given ssl folder. */
async function GetSslFilePathsAsync(sslCertKeyName: string, dir: string): Promise<[string, string]> {
    const certExt = (await TryGetSslCertKeyMetaAsync(sslCertKeyName)).certExt ?? DEFAULT_CERT_EXT;
    return [path.join(dir, `${sslCertKeyName}${certExt}`), path.join(dir, `${sslCertKeyName}.key`)];
}

/** Writes the stored cert and key into `dir` and removes them from `otherDir`, so nginx keeps exactly one copy. */
async function PlaceSslCertKeyAsync(sslCertKeyName: string, dir: string, otherDir: string): Promise<void> {
    assertSafeName(sslCertKeyName);
    const sslCertKey: SslCertKey = await GetSslCertKeyAsync(sslCertKeyName);
    const [certPath, keyPath] = await GetSslFilePathsAsync(sslCertKeyName, dir);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(certPath, sslCertKey.cert);
    await fs.writeFile(keyPath, sslCertKey.key, { mode: PRIVATE_FILE_MODE });
    await fs.chmod(keyPath, PRIVATE_FILE_MODE);
    for (const file of await GetSslFilePathsAsync(sslCertKeyName, otherDir)) await removeIfExists(file);
}

export async function EnableSslCertKeyAsync(sslCertKeyName: string): Promise<void> {
    await PlaceSslCertKeyAsync(sslCertKeyName, NginxPaths.SslCertKeys, NginxPaths.SslCertKeysDisabled);
    await SaveSslCertKeyMetaAsync(sslCertKeyName, { isEnabled: true });
    await NginxActions.ReloadNginxAsync();
}

/** Moves the cert and key to ssl-disabled/, so nginx stops loading them but still holds them. */
export async function DisabledSslCertKeyAsync(sslCertKeyName: string): Promise<void> {
    await PlaceSslCertKeyAsync(sslCertKeyName, NginxPaths.SslCertKeysDisabled, NginxPaths.SslCertKeys);
    await SaveSslCertKeyMetaAsync(sslCertKeyName, { isEnabled: false });
    await NginxActions.ReloadNginxAsync();
}

export async function GetSslCertKeyMetaAsync(sslCertKeyName: string): Promise<SslCertKeyMeta> {
    const sslCertKeyMetaPath: string = path.join(DataPaths.SslCertKeys, `${sslCertKeyName}.meta`);
    const sslCertKeyMetaContent: string = await fs.readFile(sslCertKeyMetaPath, 'utf8');
    const sslCertKeyMeta: SslCertKeyMeta = JSON.parse(sslCertKeyMetaContent);
    return sslCertKeyMeta;
}

export async function TryGetSslCertKeyMetaAsync(sslCertKeyName: string): Promise<SslCertKeyMeta> {
    try {
        return await GetSslCertKeyMetaAsync(sslCertKeyName)
    } catch (err: any) {
        if (err?.code == 'ENOENT') return {} as SslCertKeyMeta
        throw err
    }
}

async function SaveSslCertKeyMetaAsync(sslCertKeyName: string, sslCertKeyMeta: Partial<SslCertKeyMeta>): Promise<void> {
    const sslCertKeyMetaPath: string = path.join(DataPaths.SslCertKeys, `${sslCertKeyName}.meta`);
    const oldData = await TryGetSslCertKeyMetaAsync(sslCertKeyName);
    await fs.writeFile(sslCertKeyMetaPath, JSON.stringify({
        ...oldData,
        ...sslCertKeyMeta
    }, null, 2));
}

async function AttachSslCertKeyToHost(sslCertKeyName: string, hostName: string) {
    const oldMeta = await GetSslCertKeyMetaAsync(sslCertKeyName)
    const oldAttachments = new Set(oldMeta.attachedTo)
    oldAttachments.add(hostName)
    await SaveSslCertKeyMetaAsync(sslCertKeyName, {
        attachedTo: [...oldAttachments]
    })
}

async function DetachSslCertKeyToHost(sslCertKeyName: string, hostName: string) {
    const oldMeta = await GetSslCertKeyMetaAsync(sslCertKeyName)
    const oldAttachments = new Set(oldMeta.attachedTo)
    oldAttachments.delete(hostName)
    await SaveSslCertKeyMetaAsync(sslCertKeyName, {
        attachedTo: [...oldAttachments]
    })
}
//#endregion

//#region Snippets
export async function GetSnippetMetaListAsync(): Promise<SnippetMeta[]> {
    try {
        return await Promise.all(
            (await fs.readdir(DataPaths.Snippets))
                .filter((f: string) => f.endsWith('.json'))
                .map((f: string) => GetSnippetMetaAsync(f.slice(0, -5)))
        );
    } catch (err: any) {
        if (isMissingDir(err, DataPaths.Snippets)) return []
        throw err
    }
}

export async function GetSnippetAsync(snippetName: string): Promise<Snippet> {
    const snippetPath: string = path.join(DataPaths.Snippets, `${snippetName}.json`);
    const snippetContent: string = await fs.readFile(snippetPath, 'utf8');
    const snippet: Snippet = JSON.parse(snippetContent);
    return snippet;
}

export async function SaveSnippetAsync(snippetName: string, snippet: Snippet): Promise<void> {
    assertSafeName(snippetName);
    const snippetPath: string = path.join(DataPaths.Snippets, `${snippetName}.json`);
    const nSnippetPath: string = path.join(NginxPaths.Snippets, snippetName);
    const nginxConfig = BuildNginxConfig(snippet, await GetBuildOptionsAsync());
    await fs.mkdir(path.dirname(snippetPath), { recursive: true });
    await fs.mkdir(path.dirname(nSnippetPath), { recursive: true });
    await fs.writeFile(snippetPath, JSON.stringify(snippet, null, 2));
    await fs.writeFile(nSnippetPath, nginxConfig);
    await SaveSnippetMetaAsync(snippetName, { label: snippetName });
    await NginxActions.ReloadNginxAsync();
}

export async function DeleteSnippetAsync(snippetName: string): Promise<void> {
    assertSafeName(snippetName);
    await removeIfExists(path.join(DataPaths.Snippets, `${snippetName}.json`));
    await removeIfExists(path.join(DataPaths.Snippets, `${snippetName}.meta`));
    await removeIfExists(path.join(NginxPaths.Snippets, snippetName));
}

export async function GetSnippetMetaAsync(snippetName: string): Promise<SnippetMeta> {
    const snippetMetaPath: string = path.join(DataPaths.Snippets, `${snippetName}.meta`);
    const snippetMetaContent: string = await fs.readFile(snippetMetaPath, 'utf8');
    const snippetMeta: SnippetMeta = JSON.parse(snippetMetaContent);
    return snippetMeta;
}

export async function TryGetSnippetMetaAsync(snippetName: string): Promise<SnippetMeta> {
    try {
        return await GetSnippetMetaAsync(snippetName)
    } catch (err: any) {
        if (err?.code == 'ENOENT') return {} as SnippetMeta
        throw err
    }
}

async function SaveSnippetMetaAsync(snippetName: string, snippetMeta: Partial<SnippetMeta>): Promise<void> {
    const snippetMetaPath: string = path.join(DataPaths.Snippets, `${snippetName}.meta`);
    const oldData = await TryGetSnippetMetaAsync(snippetName);
    await fs.writeFile(snippetMetaPath, JSON.stringify({
        ...oldData,
        ...snippetMeta
    }, null, 2));
}

async function AttachSnippetToHost(snippetName: string, hostName: string) {
    const oldMeta = await GetSnippetMetaAsync(snippetName)
    const oldAttachments = new Set(oldMeta.attachedTo)
    oldAttachments.add(hostName)
    await SaveSnippetMetaAsync(snippetName, {
        attachedTo: [...oldAttachments]
    })
}

async function DetachSnippetFromHost(snippetName: string, hostName: string) {
    const oldMeta = await GetSnippetMetaAsync(snippetName)
    const oldAttachments = new Set(oldMeta.attachedTo)
    oldAttachments.delete(hostName)
    await SaveSnippetMetaAsync(snippetName, {
        attachedTo: [...oldAttachments]
    })
}
//#endregion

//#region Roles
export async function GetRoleListAsync(): Promise<Role[]> {
    try {
        return await Promise.all(
            (await fs.readdir(DataPaths.Roles))
                .map((f: string) => GetRoleAsync(f))
        );
    } catch (err: any) {
        if (isMissingDir(err, DataPaths.Roles)) return []
        throw err
    }
}

export async function GetRoleAsync(roleName: string): Promise<Role> {
    const rolePath: string = path.join(DataPaths.Roles, `${roleName}`);
    const roleContent: string = await fs.readFile(rolePath, 'utf8');
    const role: Role = JSON.parse(roleContent);
    return role;
}

export async function SaveRoleAsync(role: Role): Promise<void> {
    assertSafeName(role.name);
    const rolePath: string = path.join(DataPaths.Roles, `${role.name}`);
    await fs.mkdir(path.dirname(rolePath), { recursive: true });
    await fs.writeFile(rolePath, JSON.stringify(role, null, 2));

    const allRoles = (await GetRoleListAsync()).map(r => r.name === role.name ? role : r);
    const roleMap = new Map(allRoles.map(r => [r.name, r]));

    const toUpdate = bfsRoles(role.name, name =>
        allRoles.filter(r => r.inheritedBy?.includes(name)).map(r => r.name)
    );

    await Promise.all([...toUpdate].map(name => WriteRoleHtpasswdAsync(roleMap.get(name)!, roleMap)));
}

function bfsRoles(seed: string, neighbors: (name: string) => string[]): Set<string> {
    const visited = new Set<string>([seed]);
    const queue = [seed];
    while (queue.length > 0) {
        for (const name of neighbors(queue.shift()!)) {
            if (!visited.has(name)) {
                visited.add(name);
                queue.push(name);
            }
        }
    }
    return visited;
}

async function WriteRoleHtpasswdAsync(role: Role, roleMap: Map<string, Role>): Promise<void> {
    const nRolePath: string = path.join(NginxPaths.Roles, `${role.name}`);
    await fs.mkdir(path.dirname(nRolePath), { recursive: true });

    const members = bfsRoles(role.name, name => roleMap.get(name)?.inheritedBy ?? []);

    const lines = [...members]
        .map(name => roleMap.get(name))
        .filter((r): r is Role => !!r?.pass)
        .map(r => `${r.name}:${r.pass}`);

    await fs.writeFile(nRolePath, lines.join('\n') + '\n');
    await NginxActions.ReloadNginxAsync();
}

export async function SetRolePasswordAsync(role: Role, password: string): Promise<void> {
    role.pass = await bcrypt.hash(password, 10);
    await SaveRoleAsync(role);
}

export async function ClearRolePasswordAsync(role: Role): Promise<void> {
    role.pass = null;
    await SaveRoleAsync(role);
}

export async function GrantRoleAsync(role: Role, roleToGrant: Role): Promise<void> {
    const inherits: Set<string> = new Set<string>(roleToGrant.inheritedBy ?? [])
    inherits.add(role.name)
    roleToGrant.inheritedBy = [...inherits]
    await SaveRoleAsync(roleToGrant)
}

export async function RevokeRoleAsync(role: Role, roleToRevoke: Role): Promise<void> {
    const inherits: Set<string> = new Set<string>(roleToRevoke.inheritedBy ?? [])
    inherits.delete(role.name)
    roleToRevoke.inheritedBy = [...inherits]
    await SaveRoleAsync(roleToRevoke)
}

async function AttachRoleToHost(roleName: string, hostName: string) {
    const role = await GetRoleAsync(roleName)
    const oldAttachments = new Set(role.attachedTo)
    oldAttachments.add(hostName)
    role.attachedTo = [...oldAttachments]
    await SaveRoleAsync(role)
}

async function DetachRoleFromHost(roleName: string, hostName: string) {
    const role = await GetRoleAsync(roleName)
    const oldAttachments = new Set(role.attachedTo)
    oldAttachments.delete(hostName)
    role.attachedTo = [...oldAttachments]
    await SaveRoleAsync(role)
}
//#endregion

//#region Utils
export async function NginxConfigPreview(blocks: EdgeBlockData[]): Promise<string> {
    return BuildNginxConfig(blocks, await GetBuildOptionsAsync())
}

/** Build options with the certificate extension of every ssl the app knows */
async function GetBuildOptionsAsync(): Promise<BuildOptions & { certExts: Record<string, string> }> {
    const metas = await GetSslCertKeyMetaListAsync();
    const certExts = Object.fromEntries(metas.map(m => [m.label, m.certExt ?? DEFAULT_CERT_EXT]));
    return { nginxRoot: AppEnv.nginxBasePath, certExts };
}

/** Rebuilds the data folder from the nginx folder. Reads nginx only; backs up data first. */
export async function SyncFromNginxAsync(): Promise<SyncReport> {
    if (!(await checkSession())) throw new Error('Not signed in');
    return SyncDataFromNginxAsync({
        nginxRoot: AppEnv.nginxBasePath,
        dataRoot: DATA_ROOT,
        backupRoot: DATA_BACKUP_ROOT,
    });
}

//#endregion