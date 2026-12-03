import { EdgeBlockData } from '@/libs/edgeDirective';
import { inherits } from 'util';

export enum HttpProxyType {
    Advanced,
    Proxy,
    Loadbalancer,
    Redirect,
    Static
}

export type HttpHost = EdgeBlockData[];

export type HttpHostMeta = {
    label: string;
    isEnabled: boolean;
    type: HttpProxyType;
    usedSsls: string[];
    usedSnippets: string[];
    usedRoles: string[];
    quickSetup: Record<string, string | null>
}

export type SslCertKey = {
    label: string;
    cert: string;
    key: string;
}

export type SslCertKeyMeta = {
    label: string;
    isEnabled: boolean;
    attachedTo: string[];
    /** Certificate file extension in nginx/ssl; missing means the app default (.cert) */
    certExt?: string;
}

export type SyncSection = {
    added: string[];
    changed: string[];
    removed: string[];
    total: number;
}

export type SyncReport = {
    hosts: SyncSection;
    ssls: SyncSection;
    snippets: SyncSection;
    roles: SyncSection;
    warnings: string[];
    /** The sync_backup made before Sync changed anything (Settings → Backups) */
    backupName: string | null;
}

export type Snippet = EdgeBlockData[];

export type SnippetMeta = {
    label: string;
    attachedTo: string[];
}

export type Role = {
    name: string;
    pass: string | null;
    inheritedBy: string[];
    attachedTo: string[];
}