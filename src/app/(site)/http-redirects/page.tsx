'use client'

import { useEffect, useRef, useState } from 'react';
import { HttpHostMeta } from '@/types/types';
import {
    listHttpRedirects, redirectExists, saveHttpRedirect,
    deleteHttpRedirect, enableHttpRedirect, disableHttpRedirect, listSslCerts,
} from './scripts';
import {
    applyRedirectOptions, readRedirectOptions, statusCode, statusLabel,
    DEFAULT_REDIRECT_FLAGS, RedirectFlags, ReadRedirect,
} from '../_shared/redirectOptions';
import SchemeUrlInput from '@/components/ui/schemeUrlInput';
import ToggleField from '@/components/ui/toggleField';
import HttpsRedirectField from '@/components/httpsRedirectField';
import AdvancedToggle from '@/components/advancedToggle';
import DefaultServerField from '@/components/defaultServerField';
import TlsField from '@/components/tlsField';
import { parseTls, DEFAULT_TLS } from '../_shared/quickOptions';
import { findDefaultConflict, quickListenPairs, conflictMessage, loadDefaultPairs } from '../_shared/defaultServer';

import Toggle from '@/components/ui/toggle';
import HostNameCell from '@/components/hostNameCell';
import Toolbar from '@/components/toolbar';
import Button from '@/components/ui/button';
import Input from '@/components/ui/input';
import Table from '@/components/ui/table';
import Dialog from '@/components/dialog';
import { Pencil, Trash2 } from 'lucide-react';
import RowMenu from '@/components/ui/row-menu';

const selectCls = 'h-9 w-full rounded-md border border-zinc-300 bg-white px-2.5 text-sm text-zinc-900 outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:opacity-50 disabled:cursor-not-allowed';

interface RedirectFormDialogProps {
    open: boolean;
    onClose: () => void;
    onSaved: (meta: HttpHostMeta) => void;
    editMeta: HttpHostMeta | null;
    sslOptions: string[];
}

function RedirectFormDialog({ open, onClose, onSaved, editMeta, sslOptions }: RedirectFormDialogProps) {
    const [name, setName] = useState('');
    const [source, setSource] = useState('');
    const [destination, setDestination] = useState('');
    const [ssl, setSsl] = useState('');
    const [flags, setFlags] = useState<RedirectFlags>(DEFAULT_REDIRECT_FLAGS);
    const [error, setError] = useState('');
    const [saveError, setSaveError] = useState('');
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [busy, setBusy] = useState(false);
    const nameRef = useRef<HTMLInputElement>(null);
    const sourceRef = useRef<HTMLInputElement>(null);
    const isEdit = editMeta !== null;

    function setFlag<K extends keyof RedirectFlags>(key: K, value: RedirectFlags[K]) {
        setFlags(f => ({ ...f, [key]: value }));
    }

    useEffect(() => {
        if (!open) return;
        setError('');
        setSaveError('');
        setShowAdvanced(false);
        setBusy(false);
        setFlags(DEFAULT_REDIRECT_FLAGS);
        setSsl('');
        if (editMeta) {
            setSource(editMeta.quickSetup?.source ?? '');
            setDestination(editMeta.quickSetup?.destination ?? '');
            readRedirectOptions(editMeta.label)
                .then(read => {
                    if (!read) return;
                    setDestination(read.destination);
                    setSsl(read.ssl ?? '');
                    setFlags({
                        scheme: read.scheme, httpsRedirect: read.httpsRedirect, keepPath: read.keepPath,
                        isPermanent: read.isPermanent, keepMethod: read.keepMethod,
                        defaultServer: read.defaultServer, tls: read.tls,
                    });
                    setShowAdvanced(read.defaultServer || read.tls !== DEFAULT_TLS);
                })
                .catch(() => setFlags(DEFAULT_REDIRECT_FLAGS));
            setTimeout(() => sourceRef.current?.focus(), 50);
        } else {
            setName('');
            setSource('');
            setDestination('');
            setTimeout(() => nameRef.current?.focus(), 50);
        }
    }, [open, editMeta]);

    async function submit() {
        const slug = isEdit ? editMeta!.label : name.trim();
        if (!slug || !source.trim() || !destination.trim()) return;
        setBusy(true);
        if (!isEdit && await redirectExists(slug)) {
            setError('A redirect with that name already exists');
            setBusy(false);
            return;
        }
        const options = { ...flags, source: source.trim(), destination: destination.trim(), ssl: ssl.trim() || null };
        if (flags.defaultServer) {
            const conflict = await findDefaultConflict(slug, quickListenPairs(!!options.ssl, flags.httpsRedirect));
            if (conflict) { setSaveError(conflictMessage(conflict)); setBusy(false); return; }
        }
        const saved = await saveHttpRedirect(slug, options.source, options.destination, options.isPermanent);
        const meta = await applyRedirectOptions(slug, saved, options);
        onSaved(meta);
        setBusy(false);
    }

    function onKeyDown(e: React.KeyboardEvent) {
        if (e.key === 'Enter') submit();
    }

    const tlsError = !!ssl && !!parseTls(flags.tls).error;
    const canSubmit = !busy && !tlsError && (isEdit || !!name.trim()) && !!source.trim() && !!destination.trim();
    const code = statusCode(flags.isPermanent, flags.keepMethod);

    return (
        <Dialog open={open} title={isEdit ? `Edit '${editMeta!.label}'` : 'New Redirect'} onCancel={onClose}>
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
                            placeholder="my-redirect"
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
                        placeholder="old.example.com"
                    />
                </label>
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">Destination</span>
                    <SchemeUrlInput
                        scheme={flags.scheme}
                        onSchemeChange={v => setFlag('scheme', v)}
                        value={destination}
                        onChange={setDestination}
                        onKeyDown={onKeyDown}
                        placeholder="new.example.com"
                    />
                </label>
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">
                        SSL Certificate{' '}
                        <span className="text-zinc-400 font-normal">(optional)</span>
                    </span>
                    <select value={ssl} onChange={e => setSsl(e.target.value)} className={selectCls}>
                        <option value="">None (http only)</option>
                        {sslOptions.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                        ))}
                    </select>
                    <span className="text-xs text-zinc-500">
                        Needed for visitors who arrive on https:// at the source, whatever the destination uses.
                    </span>
                </label>
                {ssl && (
                    <HttpsRedirectField
                        checked={flags.httpsRedirect}
                        onChange={v => setFlag('httpsRedirect', v)}
                        hint={flags.httpsRedirect
                            ? 'Also answers http:// at the source and sends visitors straight to the destination.'
                            : 'Only answers https:// at the source. Use this when another host already redirects all HTTP traffic.'}
                    />
                )}
                <ToggleField
                    label="Keep path"
                    checked={flags.keepPath}
                    onChange={v => setFlag('keepPath', v)}
                    hint={flags.keepPath
                        ? 'old.example.com/page?x=1 goes to the same path and query on the destination.'
                        : 'Every page goes to the destination address as typed.'}
                />
                <ToggleField
                    label="Permanent"
                    checked={flags.isPermanent}
                    onChange={v => setFlag('isPermanent', v)}
                    hint="Browsers remember a permanent redirect and keep following it even after you change it."
                />
                <ToggleField
                    label="Keep request method"
                    checked={flags.keepMethod}
                    onChange={v => setFlag('keepMethod', v)}
                    hint="Uploads, form posts and API calls are re-sent as-is. Off lets browsers switch them to a plain page load."
                />
                <span className="text-xs text-zinc-500">Status code: <span className="font-medium text-zinc-700">{statusLabel(code)}</span></span>
                {showAdvanced && (
                    <div className="flex flex-col gap-4 border-t border-zinc-200 pt-4">
                        <DefaultServerField checked={flags.defaultServer} onChange={v => { setFlag('defaultServer', v); setSaveError(''); }} />
                        {ssl && <TlsField value={flags.tls} onChange={v => setFlag('tls', v)} />}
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

type DetailsSetter = (update: (prev: Record<string, ReadRedirect | null>) => Record<string, ReadRedirect | null>) => void;

/** Reads each redirect's real status, scheme and SSL from its saved config (quickSetup only knows 301/302). */
function loadRedirectDetails(labels: string[], setDetails: DetailsSetter) {
    labels.forEach(label => readRedirectOptions(label)
        .then(read => setDetails(prev => ({ ...prev, [label]: read })))
        .catch(() => setDetails(prev => ({ ...prev, [label]: null }))));
}

export default function HttpRedirectsPage() {
    const [redirects, setRedirects] = useState<HttpHostMeta[] | null>(null);
    const [toggling, setToggling] = useState<Record<string, boolean>>({});
    const [formOpen, setFormOpen] = useState(false);
    const [editingRedirect, setEditingRedirect] = useState<string | null>(null);
    const [deletingRedirect, setDeletingRedirect] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);
    const [sslOptions, setSslOptions] = useState<string[]>([]);
    const [details, setDetails] = useState<Record<string, ReadRedirect | null>>({});
    const [defaults, setDefaults] = useState<Record<string, string[]>>({});

    useEffect(() => {
        listHttpRedirects().then(list => { setRedirects(list); loadRedirectDetails(list.map(r => r.label), setDetails); loadDefaultPairs(list.map(r => r.label), setDefaults); });
        listSslCerts().then(setSslOptions);
    }, []);

    async function handleToggle(label: string, next: boolean) {
        setToggling(prev => ({ ...prev, [label]: true }));
        const meta = next ? await enableHttpRedirect(label) : await disableHttpRedirect(label);
        if (meta) setRedirects(prev => prev?.map(r => r.label === label ? meta : r) ?? null);
        setToggling(prev => ({ ...prev, [label]: false }));
    }

    async function confirmDelete() {
        if (!deletingRedirect) return;
        setDeleting(true);
        await deleteHttpRedirect(deletingRedirect);
        setRedirects(prev => prev?.filter(r => r.label !== deletingRedirect) ?? null);
        setDeletingRedirect(null);
        setDeleting(false);
    }

    function openCreate() { setEditingRedirect(null); setFormOpen(true); }
    function openEdit(label: string) { setEditingRedirect(label); setFormOpen(true); }

    return (
        <div className="flex flex-col h-full bg-zinc-50 text-zinc-900">
            <Toolbar title="Http Redirects">
                <Button variant="solid" onClick={openCreate}>New Redirect</Button>
            </Toolbar>

            <RedirectFormDialog
                open={formOpen}
                onClose={() => setFormOpen(false)}
                onSaved={meta => {
                    setFormOpen(false);
                    loadRedirectDetails([meta.label], setDetails);
                    loadDefaultPairs([meta.label], setDefaults);
                    setRedirects(prev => {
                        if (!prev) return [meta];
                        const idx = prev.findIndex(r => r.label === meta.label);
                        return idx >= 0 ? prev.map(r => r.label === meta.label ? meta : r) : [...prev, meta];
                    });
                }}
                editMeta={redirects?.find(r => r.label === editingRedirect) ?? null}
                sslOptions={sslOptions}
            />

            <div className="flex-1 overflow-auto p-5">
                {redirects === null ? (
                    <div className="flex items-center justify-center h-32 text-sm text-zinc-500">Loading…</div>
                ) : redirects.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-48 gap-2">
                        <span className="text-sm text-zinc-500">No redirects yet.</span>
                        <Button variant="solid" onClick={openCreate}>New Redirect</Button>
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
                                key: 'quickSetup.destination',
                                label: 'Destination',
                                render: (_val, row) => {
                                    const d = details[row.label];
                                    return d ? `${d.scheme}://${d.destination}${d.keepPath ? ' (keeps path)' : ''}` : (row.quickSetup?.destination ?? '');
                                },
                            },
                            {
                                key: 'quickSetup.ssl',
                                label: 'SSL',
                                render: (_val, row) => details[row.label]?.ssl ?? '—',
                            },
                            {
                                key: 'quickSetup.isPermanent',
                                label: 'Type',
                                render: (_val, row) => {
                                    const d = details[row.label];
                                    if (d) return statusLabel(d.status);
                                    return row.quickSetup?.isPermanent === 'false' ? '302 Temporary' : '301 Permanent';
                                },
                            },
                        ]}
                        data={redirects}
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
                                    onClick: () => setDeletingRedirect(row.label),
                                },
                            ]} />
                        )}
                    />
                )}
            </div>

            <Dialog
                open={deletingRedirect !== null}
                title={`Delete '${deletingRedirect}'`}
                onCancel={() => !deleting && setDeletingRedirect(null)}
            >
                <p className="text-sm text-zinc-600 mb-4">This cannot be undone.</p>
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setDeletingRedirect(null)} disabled={deleting}>Cancel</Button>
                    <Button variant="solid" color="danger" onClick={confirmDelete} disabled={deleting}>
                        {deleting ? 'Deleting…' : 'Delete'}
                    </Button>
                </div>
            </Dialog>
        </div>
    );
}
