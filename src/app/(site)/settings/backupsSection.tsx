'use client'

import { useCallback, useEffect, useState } from 'react';
import { ArchiveRestore, Trash2 } from 'lucide-react';
import { CreateBackupAsync, DeleteBackupAsync, ListBackupsAsync, RestoreBackupAsync } from '@/libs/settings.actions';
import type { BackupInfo } from '@/libs/backups';
import Button from '@/components/ui/button';
import Dialog from '@/components/dialog';
import Section, { StatusText } from './section';

const KIND_LABEL: Record<BackupInfo['kind'], string> = {
    manual: 'Manual',
    sync: 'Before Sync',
    restore: 'Before restore',
    legacy: 'Old Sync (data only)',
};

type Pending = { action: 'restore' | 'delete'; backup: BackupInfo } | null;

function formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(iso: string): string {
    return new Date(iso).toLocaleString();
}

function ConfirmText({ pending }: { pending: NonNullable<Pending> }) {
    if (pending.action === 'delete') {
        return <p className="text-sm text-zinc-600"><strong>{pending.backup.name}</strong> will be deleted for good.</p>;
    }
    return (
        <p className="text-sm text-zinc-600">
            The nginx folder and the app&apos;s data are replaced with <strong>{pending.backup.name}</strong>.
            Your login and settings are kept. A <strong>restore_backup</strong> of how things are now is made
            first, so this can be undone. Then nginx is tested and reloaded as the Nginx setting says.
        </p>
    );
}

/** Make, restore and delete backups of the nginx and data folders. */
export default function BackupsSection() {
    const [backups, setBackups] = useState<BackupInfo[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [pending, setPending] = useState<Pending>(null);

    const refresh = useCallback(async () => {
        const result = await ListBackupsAsync();
        if (result.ok) setBackups(result.value);
        else setError(result.error);
    }, []);

    useEffect(() => {
        ListBackupsAsync().then(r => r.ok ? setBackups(r.value) : setError(r.error));
    }, []);

    async function run<T>(work: () => Promise<{ ok: true; value: T } | { ok: false; error: string }>, done: (value: T) => string) {
        setBusy(true);
        setError(null);
        setMessage(null);
        const result = await work();
        if (result.ok) setMessage(done(result.value));
        else setError(result.error);
        await refresh();
        setBusy(false);
        return result.ok;
    }

    function backUp() {
        run(CreateBackupAsync, name => `Made ${name}`);
    }

    async function confirm() {
        if (!pending) return;
        const { action, backup } = pending;
        setPending(null);
        if (action === 'delete') {
            await run(() => DeleteBackupAsync(backup.name), () => `Deleted ${backup.name}`);
            return;
        }
        const restored = await run(() => RestoreBackupAsync(backup.name),
            safety => `Restored ${backup.name}${safety ? `; the state before is in ${safety}` : ''}. Reloading…`);
        // every page loads its lists on mount, so reload to show the restored data
        if (restored) window.location.reload();
    }

    return (
        <Section title="Backups" description="Copies of the nginx folder and the app's data. Sync makes one before it runs. They are kept until you delete them.">
            <div className="flex items-center justify-between gap-3">
                <StatusText error={error} message={message} />
                <Button variant="solid" onClick={backUp} disabled={busy} className="ml-auto">
                    {busy ? 'Working…' : 'Back up now'}
                </Button>
            </div>

            {backups === null ? (
                <span className="text-sm text-zinc-400">Loading…</span>
            ) : backups.length === 0 ? (
                <span className="text-sm text-zinc-400">No backups yet.</span>
            ) : (
                <ul className="flex flex-col divide-y divide-zinc-100 rounded-md border border-zinc-200">
                    {backups.map(b => (
                        <li key={b.name} className="flex items-center gap-3 px-3 py-2">
                            <div className="flex flex-col min-w-0 flex-1">
                                <span className="text-sm font-mono text-zinc-800 truncate" title={b.name}>{b.name}</span>
                                <span className="text-xs text-zinc-400">
                                    {KIND_LABEL[b.kind]} · {formatTime(b.createdAt)} · {formatSize(b.sizeBytes)}
                                </span>
                            </div>
                            <button
                                onClick={() => setPending({ action: 'restore', backup: b })}
                                disabled={busy || !b.isRestorable}
                                title={b.isRestorable ? 'Restore' : 'Holds only the data folder, so it can’t be restored'}
                                aria-label={`Restore ${b.name}`}
                                className="p-1.5 rounded-md text-zinc-400 hover:text-brand hover:bg-brand/10 disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                            >
                                <ArchiveRestore size={15} strokeWidth={1.75} />
                            </button>
                            <button
                                onClick={() => setPending({ action: 'delete', backup: b })}
                                disabled={busy}
                                title="Delete"
                                aria-label={`Delete ${b.name}`}
                                className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 cursor-pointer"
                            >
                                <Trash2 size={15} strokeWidth={1.75} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            <Dialog
                open={pending !== null}
                title={pending?.action === 'delete' ? 'Delete backup' : 'Restore backup'}
                onCancel={() => setPending(null)}
            >
                {pending && (
                    <div className="flex flex-col gap-4">
                        <ConfirmText pending={pending} />
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" onClick={() => setPending(null)}>Cancel</Button>
                            <Button variant="solid" color={pending.action === 'delete' ? 'danger' : 'brand'} onClick={confirm}>
                                {pending.action === 'delete' ? 'Delete' : 'Restore'}
                            </Button>
                        </div>
                    </div>
                )}
            </Dialog>
        </Section>
    );
}
