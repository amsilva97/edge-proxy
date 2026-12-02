"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { EdgeProxy } from "@/libs/edgeProxy";
import { SyncReport, SyncSection } from "@/types/types";
import Dialog from "@/components/dialog";
import Button from "@/components/ui/button";

type SyncState =
    | { step: 'closed' }
    | { step: 'confirm' }
    | { step: 'running' }
    | { step: 'done'; report: SyncReport }
    | { step: 'failed'; error: string };

const SECTIONS: { key: keyof Pick<SyncReport, 'hosts' | 'ssls' | 'snippets' | 'roles'>; label: string }[] = [
    { key: 'hosts', label: 'Hosts' },
    { key: 'ssls', label: 'SSLs' },
    { key: 'snippets', label: 'Snippets' },
    { key: 'roles', label: 'Roles' },
];

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

function SectionRow({ label, section }: { label: string; section: SyncSection }) {
    const parts = [
        section.added.length ? `added ${section.added.join(', ')}` : '',
        section.changed.length ? `updated ${section.changed.join(', ')}` : '',
        section.removed.length ? `removed ${section.removed.join(', ')}` : '',
    ].filter(Boolean);
    return (
        <li className="text-sm">
            <span className="font-medium text-zinc-800">{label}</span>
            <span className="text-zinc-500"> · {section.total}</span>
            <div className="text-xs text-zinc-600 break-words">{parts.length ? parts.join('; ') : 'no changes'}</div>
        </li>
    );
}

function SyncResult({ report }: { report: SyncReport }) {
    return (
        <div className="flex flex-col gap-3 max-h-[60vh] overflow-auto">
            <ul className="flex flex-col gap-2">
                {SECTIONS.map(s => <SectionRow key={s.key} label={s.label} section={report[s.key]} />)}
            </ul>
            {report.warnings.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2">
                    <span className="text-xs font-semibold text-amber-800">Warnings</span>
                    <ul className="mt-1 list-disc pl-4 text-xs text-amber-800">
                        {report.warnings.map(w => <li key={w}>{w}</li>)}
                    </ul>
                </div>
            )}
            {report.backupPath && (
                <span className="text-xs text-zinc-500">Previous data saved to {report.backupPath}</span>
            )}
        </div>
    );
}

/** Sidebar entry that rebuilds the app's data from the nginx folder */
export default function SyncNavItem({ collapsed }: { collapsed: boolean }) {
    const [state, setState] = useState<SyncState>({ step: 'closed' });

    async function runSync() {
        setState({ step: 'running' });
        try {
            setState({ step: 'done', report: await EdgeProxy.SyncFromNginxAsync() });
        } catch (err: unknown) {
            setState({ step: 'failed', error: errorMessage(err) });
        }
    }

    function close() {
        const synced = state.step === 'done';
        setState({ step: 'closed' });
        // every page loads its lists on mount, so reload to show the synced data
        if (synced) window.location.reload();
    }

    const isRunning = state.step === 'running';

    return (
        <li>
            <button
                onClick={() => setState({ step: 'confirm' })}
                title={collapsed ? 'Sync' : undefined}
                className="flex items-center h-9 px-3 w-full text-sm transition-colors cursor-pointer text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 border-l-2 border-transparent"
            >
                <div className="flex items-center justify-center w-5 shrink-0">
                    <RefreshCw size={15} strokeWidth={1.75} className={isRunning ? 'animate-spin' : ''} />
                </div>
                {!collapsed && <span className="ml-2 whitespace-nowrap overflow-hidden">Sync</span>}
            </button>

            <Dialog open={state.step !== 'closed'} title="Sync from nginx" onCancel={isRunning ? undefined : close}>
                {(state.step === 'confirm' || state.step === 'running') && (
                    <div className="flex flex-col gap-4">
                        <p className="text-sm text-zinc-600">
                            Reads sites-available, sites-enabled, ssl, ssl-disabled, snippets and roles in the nginx
                            folder and rebuilds the app&apos;s records to match: records nginx no longer has are removed,
                            and each host gets the quick type (Proxy, Redirect, …) that reproduces it, or Advanced.
                            nginx itself is not changed. The current data folder is backed up first.
                        </p>
                        <div className="flex justify-end gap-2">
                            <Button variant="outline" onClick={close} disabled={isRunning}>Cancel</Button>
                            <Button variant="solid" onClick={runSync} disabled={isRunning}>
                                {isRunning ? 'Syncing…' : 'Sync'}
                            </Button>
                        </div>
                    </div>
                )}
                {state.step === 'done' && (
                    <div className="flex flex-col gap-4">
                        <SyncResult report={state.report} />
                        <div className="flex justify-end"><Button variant="solid" onClick={close}>Done</Button></div>
                    </div>
                )}
                {state.step === 'failed' && (
                    <div className="flex flex-col gap-4">
                        <span className="text-sm text-red-600">Sync failed: {state.error}</span>
                        <div className="flex justify-end"><Button variant="outline" onClick={close}>Close</Button></div>
                    </div>
                )}
            </Dialog>
        </li>
    );
}
