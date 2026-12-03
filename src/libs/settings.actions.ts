'use server'
import { checkSession } from './auth.actions';
import { ActionResult, toResult } from './actionResult';
import { AppSettings, NginxApplyMode, isNginxApplyMode, readSettingsAsync, writeSettingsAsync } from './settings';
import { BackupInfo, createBackupAsync, deleteBackupAsync, listBackupsAsync, restoreBackupAsync } from './backups';
import { DATA_BACKUP_ROOT, DATA_ROOT } from './appPaths';
import { AppEnv } from './appEnv';
import { applyNginxChangesAsync, dismissNginxCheckAsync } from './nginxApply';

async function requireSession(): Promise<void> {
    if (!(await checkSession())) throw new Error('Not signed in');
}

const roots = () => ({ nginxRoot: AppEnv.nginxBasePath, dataRoot: DATA_ROOT, backupRoot: DATA_BACKUP_ROOT });

export async function GetSettingsAsync(): Promise<ActionResult<AppSettings>> {
    return toResult(async () => {
        await requireSession();
        return readSettingsAsync();
    });
}

export async function SaveNginxApplyModeAsync(mode: NginxApplyMode): Promise<ActionResult<AppSettings>> {
    return toResult(async () => {
        await requireSession();
        if (!isNginxApplyMode(mode)) throw new Error(`Unknown setting: ${JSON.stringify(mode)}`);
        const settings = { ...(await readSettingsAsync()), nginxApply: mode };
        await writeSettingsAsync(settings);
        return settings;
    });
}

/** The banner's "Test and reload": tests and reloads whatever the setting says. */
export async function ApplyNginxNowAsync(): Promise<ActionResult> {
    return toResult(async () => {
        await requireSession();
        await applyNginxChangesAsync({ force: true });
    });
}

export async function DismissNginxCheckAsync(): Promise<ActionResult> {
    return toResult(async () => {
        await requireSession();
        await dismissNginxCheckAsync();
    });
}

export async function ListBackupsAsync(): Promise<ActionResult<BackupInfo[]>> {
    return toResult(async () => {
        await requireSession();
        return listBackupsAsync(DATA_BACKUP_ROOT);
    });
}

export async function CreateBackupAsync(): Promise<ActionResult<string>> {
    return toResult(async () => {
        await requireSession();
        const name = await createBackupAsync(roots(), 'manual');
        if (!name) throw new Error('There is no nginx or data folder to back up');
        return name;
    });
}

export async function DeleteBackupAsync(name: string): Promise<ActionResult> {
    return toResult(async () => {
        await requireSession();
        await deleteBackupAsync(DATA_BACKUP_ROOT, name);
    });
}

/** Restores the backup, then tests and reloads nginx as the setting says. Returns the restore_backup's name. */
export async function RestoreBackupAsync(name: string): Promise<ActionResult<string | null>> {
    return toResult(async () => {
        await requireSession();
        const safetyName = await restoreBackupAsync(roots(), name);
        await applyNginxChangesAsync();
        return safetyName;
    });
}
