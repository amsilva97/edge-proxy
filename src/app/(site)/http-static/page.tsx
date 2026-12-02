'use client'

import { useEffect, useRef, useState } from 'react';
import { HttpHostMeta } from '@/types/types';
import {
    listHttpStatics, staticExists, saveHttpStatic,
    deleteHttpStatic, enableHttpStatic, disableHttpStatic,
    listSslCerts, listRoles, listSnippets,
} from './scripts';
import { applyQuickOptions, readQuickOptions, parseTls, DEFAULT_QUICK_FLAGS, DEFAULT_TLS, QuickOptionFlags } from '../_shared/quickOptions';
import AdvancedToggle from '@/components/advancedToggle';
import DefaultServerField from '@/components/defaultServerField';
import TlsField from '@/components/tlsField';
import LargeHeadersField from '@/components/largeHeadersField';
import SnippetsField from '@/components/snippetsField';
import { findDefaultConflict, quickListenPairs, conflictMessage } from '../_shared/defaultServer';

import HttpsRedirectField from '@/components/httpsRedirectField';
import Toggle from '@/components/ui/toggle';
import HostNameCell from '@/components/hostNameCell';
import { loadDefaultPairs } from '../_shared/defaultServer';
import Toolbar from '@/components/toolbar';
import Button from '@/components/ui/button';
import Input from '@/components/ui/input';
import Table from '@/components/ui/table';
import Dialog from '@/components/dialog';
import { Pencil, Trash2 } from 'lucide-react';
import RowMenu from '@/components/ui/row-menu';

const selectCls = 'h-9 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm text-zinc-900 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:opacity-50 disabled:cursor-not-allowed';

interface StaticFormDialogProps {
    open: boolean;
    onClose: () => void;
    onSaved: (meta: HttpHostMeta) => void;
    editMeta: HttpHostMeta | null;
    sslOptions: string[];
    roleOptions: string[];
    snippetOptions: string[];
}

function StaticFormDialog({ open, onClose, onSaved, editMeta, sslOptions, roleOptions, snippetOptions }: StaticFormDialogProps) {
    const [name, setName] = useState('');
    const [source, setSource] = useState('');
    const [pathToFile, setPathToFile] = useState('');
    const [isSpa, setIsSpa] = useState(false);
    const [ssl, setSsl] = useState('');
    const [accessRole, setAccessRole] = useState('');
    const [flags, setFlags] = useState<QuickOptionFlags>(DEFAULT_QUICK_FLAGS);
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [saveError, setSaveError] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const nameRef = useRef<HTMLInputElement>(null);
    const sourceRef = useRef<HTMLInputElement>(null);
    const isEdit = editMeta !== null;

    useEffect(() => {
        if (!open) return;
        setError('');
        setSaveError('');
        setFlags(DEFAULT_QUICK_FLAGS);
        setShowAdvanced(false);
        setBusy(false);
        if (editMeta) {
            setSource(editMeta.quickSetup?.source ?? '');
            setPathToFile(editMeta.quickSetup?.pathToFile ?? '');
            setIsSpa(editMeta.quickSetup?.isSpa === 'true');
            setSsl(editMeta.quickSetup?.ssl ?? '');
            setAccessRole(editMeta.quickSetup?.accessRole ?? '');
            readQuickOptions(editMeta.label)
                .then(read => { setFlags(read); setShowAdvanced(read.defaultServer || read.largeHeaders || read.snippets.length > 0 || read.tls !== DEFAULT_TLS); })
                .catch(() => setFlags(DEFAULT_QUICK_FLAGS));
            setTimeout(() => sourceRef.current?.focus(), 50);
        } else {
            setName('');
            setSource('');
            setPathToFile('');
            setIsSpa(false);
            setSsl('');
            setAccessRole('');
            setTimeout(() => nameRef.current?.focus(), 50);
        }
    }, [open, editMeta]);

    async function submit() {
        const slug = isEdit ? editMeta!.label : name.trim();
        if (!slug || !source.trim() || !pathToFile.trim()) return;
        setBusy(true);
        if (!isEdit && await staticExists(slug)) {
            setError('A static host with that name already exists');
            setBusy(false);
            return;
        }
        const sslName = ssl.trim() || null;
        const role = accessRole.trim() || null;
        if (flags.defaultServer) {
            const conflict = await findDefaultConflict(slug, quickListenPairs(!!sslName));
            if (conflict) { setSaveError(conflictMessage(conflict)); setBusy(false); return; }
        }
        const saved = await saveHttpStatic(slug, source.trim(), pathToFile.trim(), isSpa, sslName, role);
        const meta = await applyQuickOptions(slug, saved, { ...DEFAULT_QUICK_FLAGS, ssl: sslName, accessRole: role, sendAuthHeader: true, httpsRedirect: flags.httpsRedirect, tls: flags.tls, defaultServer: flags.defaultServer,
            largeHeaders: flags.largeHeaders, snippets: flags.snippets });
        onSaved(meta);
        setBusy(false);
    }

    function onKeyDown(e: React.KeyboardEvent) {
        if (e.key === 'Enter') submit();
    }

    const tlsError = !!ssl && !!parseTls(flags.tls).error;
    const canSubmit = !busy && !tlsError && (isEdit || !!name.trim()) && !!source.trim() && !!pathToFile.trim();

    return (
        <Dialog open={open} title={isEdit ? `Edit '${editMeta!.label}'` : 'New Static Host'} onCancel={onClose}>
            <div className="flex flex-col gap-4">
                {!isEdit && (
                    <label className="flex flex-col gap-1.5">
                        <span className="text-sm font-medium text-zinc-700">Name</span>
                        <Input
                            ref={nameRef}
                            type="text"
                            value={name}
                            onChange={e => { setName(e.target.value); setError(''); }}
                            onKeyDown={onKeyDown}
                            placeholder="my-site"
                        />
                        {error && <span className="text-xs text-red-500">{error}</span>}
                    </label>
                )}
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">Source</span>
                    <Input
                        ref={sourceRef}
                        type="text"
                        value={source}
                        onChange={e => setSource(e.target.value)}
                        onKeyDown={onKeyDown}
                        placeholder="example.com"
                    />
                </label>
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">Path to Files</span>
                    <Input
                        type="text"
                        value={pathToFile}
                        onChange={e => setPathToFile(e.target.value)}
                        onKeyDown={onKeyDown}
                        placeholder="/var/www/html"
                    />
                </label>
                <label className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium text-zinc-700">
                        Single Page App
                        <span className="ml-1.5 text-zinc-400 font-normal text-xs">(routes fall back to index.html)</span>
                    </span>
                    <Toggle checked={isSpa} onChange={setIsSpa} />
                </label>
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">
                        SSL Certificate{' '}
                        <span className="text-zinc-400 font-normal">(optional)</span>
                    </span>
                    <select value={ssl} onChange={e => setSsl(e.target.value)} className={selectCls}>
                        <option value="">None</option>
                        {sslOptions.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                        ))}
                    </select>
                </label>
                {ssl && <HttpsRedirectField checked={flags.httpsRedirect} onChange={v => setFlags(f => ({ ...f, httpsRedirect: v }))} />}
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">
                        Access Role{' '}
                        <span className="text-zinc-400 font-normal">(optional)</span>
                    </span>
                    <select value={accessRole} onChange={e => setAccessRole(e.target.value)} className={selectCls}>
                        <option value="">None</option>
                        {roleOptions.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                        ))}
                    </select>
                </label>
                {showAdvanced && (
                    <div className="flex flex-col gap-4 border-t border-zinc-200 pt-4">
                        <DefaultServerField checked={flags.defaultServer} onChange={v => { setFlags(f => ({ ...f, defaultServer: v })); setSaveError(''); }} />
                        <LargeHeadersField checked={flags.largeHeaders} onChange={v => setFlags(f => ({ ...f, largeHeaders: v }))} />
                        {ssl && <TlsField value={flags.tls} onChange={v => setFlags(f => ({ ...f, tls: v }))} />}
                        <SnippetsField options={snippetOptions} selected={flags.snippets} onChange={v => setFlags(f => ({ ...f, snippets: v }))} />
                    </div>
                )}
                {saveError && <span className="text-xs text-red-500">{saveError}</span>}
                <div className="flex items-center gap-2 pt-1">
                    <AdvancedToggle open={showAdvanced} onToggle={() => setShowAdvanced(v => !v)} />
                    <Button variant="outline" onClick={onClose} disabled={busy} className="ml-auto">Cancel</Button>
                    <Button variant="solid" onClick={submit} disabled={!canSubmit}>
                        {isEdit ? (busy ? 'Saving…' : 'Save') : (busy ? 'Creating…' : 'Create')}
                    </Button>
                </div>
            </div>
        </Dialog>
    );
}

export default function HttpStaticPage() {
    const [statics, setStatics] = useState<HttpHostMeta[] | null>(null);
    const [sslOptions, setSslOptions] = useState<string[]>([]);
    const [roleOptions, setRoleOptions] = useState<string[]>([]);
    const [snippetOptions, setSnippetOptions] = useState<string[]>([]);
    const [toggling, setToggling] = useState<Record<string, boolean>>({});
    const [formOpen, setFormOpen] = useState(false);
    const [editingStatic, setEditingStatic] = useState<string | null>(null);
    const [deletingStatic, setDeletingStatic] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);

    const [defaults, setDefaults] = useState<Record<string, string[]>>({});

    function refresh() { listHttpStatics().then(list => { setStatics(list); loadDefaultPairs(list.map(h => h.label), setDefaults); }); }

    useEffect(() => {
        refresh();
        listSslCerts().then(setSslOptions);
        listRoles().then(setRoleOptions);
        listSnippets().then(setSnippetOptions);
    }, []);

    async function handleToggle(label: string, next: boolean) {
        setToggling(prev => ({ ...prev, [label]: true }));
        const meta = next ? await enableHttpStatic(label) : await disableHttpStatic(label);
        if (meta) setStatics(prev => prev?.map(s => s.label === label ? meta : s) ?? null);
        setToggling(prev => ({ ...prev, [label]: false }));
    }

    async function confirmDelete() {
        if (!deletingStatic) return;
        setDeleting(true);
        await deleteHttpStatic(deletingStatic);
        setStatics(prev => prev?.filter(s => s.label !== deletingStatic) ?? null);
        setDeletingStatic(null);
        setDeleting(false);
    }

    function openCreate() { setEditingStatic(null); setFormOpen(true); }
    function openEdit(label: string) { setEditingStatic(label); setFormOpen(true); }

    return (
        <div className="flex flex-col h-full bg-zinc-50 text-zinc-900">
            <Toolbar title="Http Static">
                <Button variant="solid" onClick={openCreate}>New Static Host</Button>
            </Toolbar>

            <StaticFormDialog
                open={formOpen}
                onClose={() => setFormOpen(false)}
                onSaved={meta => {
                    setFormOpen(false);
                    loadDefaultPairs([meta.label], setDefaults);
                    setStatics(prev => {
                        if (!prev) return [meta];
                        const idx = prev.findIndex(s => s.label === meta.label);
                        return idx >= 0 ? prev.map(s => s.label === meta.label ? meta : s) : [...prev, meta];
                    });
                }}
                editMeta={statics?.find(s => s.label === editingStatic) ?? null}
                sslOptions={sslOptions}
                roleOptions={roleOptions}
                snippetOptions={snippetOptions}
            />

            <div className="flex-1 overflow-auto p-5">
                {statics === null ? (
                    <div className="flex items-center justify-center h-32 text-sm text-zinc-500">Loading…</div>
                ) : statics.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-48 gap-2">
                        <span className="text-sm text-zinc-500">No static hosts yet.</span>
                        <Button variant="solid" onClick={openCreate}>New Static Host</Button>
                    </div>
                ) : (
                    <Table
                        columns={[
                            {
                                key: 'isEnabled',
                                label: 'Status',
                                width: '1px',
                                render: (_val, row) => (
                                    <Toggle
                                        checked={row.isEnabled}
                                        onChange={next => handleToggle(row.label, next)}
                                        disabled={toggling[row.label]}
                                    />
                                ),
                            },
                            { key: 'label', label: 'Name', render: (_val, row) => <HostNameCell label={row.label} defaultPairs={defaults[row.label]} /> },
                            {
                                key: 'quickSetup.source',
                                label: 'Source',
                                render: (_val, row) => row.quickSetup?.source ?? '',
                            },
                            {
                                key: 'quickSetup.pathToFile',
                                label: 'Path',
                                render: (_val, row) => row.quickSetup?.pathToFile ?? '',
                            },
                            {
                                key: 'quickSetup.isSpa',
                                label: 'SPA',
                                render: (_val, row) => row.quickSetup?.isSpa === 'true' ? 'Yes' : 'No',
                            },
                            {
                                key: 'quickSetup.ssl',
                                label: 'SSL',
                                render: (_val, row) => row.quickSetup?.ssl ?? '—',
                            },
                            {
                                key: 'quickSetup.accessRole',
                                label: 'Access Role',
                                render: (_val, row) => row.quickSetup?.accessRole ?? '—',
                            },
                        ]}
                        data={statics}
                        rowKey={row => row.label}
                        actions={row => (
                            <RowMenu items={[
                                {
                                    label: 'Edit',
                                    icon: <Pencil size={14} strokeWidth={1.75} />,
                                    onClick: () => openEdit(row.label),
                                },
                                {
                                    label: 'Delete',
                                    icon: <Trash2 size={14} strokeWidth={1.75} />,
                                    variant: 'danger',
                                    onClick: () => setDeletingStatic(row.label),
                                },
                            ]} />
                        )}
                    />
                )}
            </div>

            <Dialog
                open={deletingStatic !== null}
                title={`Delete '${deletingStatic}'`}
                onCancel={() => !deleting && setDeletingStatic(null)}
            >
                <p className="text-sm text-zinc-600 mb-4">This cannot be undone.</p>
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setDeletingStatic(null)} disabled={deleting}>Cancel</Button>
                    <Button variant="solid" color="danger" onClick={confirmDelete} disabled={deleting}>
                        {deleting ? 'Deleting…' : 'Delete'}
                    </Button>
                </div>
            </Dialog>
        </div>
    );
}
