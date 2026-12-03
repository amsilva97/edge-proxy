'use client'

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { listProxies, deleteProxy, proxyExists, createProxy, enableProxy, disableProxy } from './scripts';
import { HttpHostMeta, HttpProxyType } from '@/types/types';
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

function NewAdvancedConfigDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
    const [name, setName] = useState('');
    const [error, setError] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    const router = useRouter();

    useEffect(() => {
        if (open) {
            setName('');
            setError('');
            setTimeout(() => inputRef.current?.focus(), 50);
        }
    }, [open]);

    async function submit() {
        const slug = name.trim();
        if (!slug) return;
        if (await proxyExists(slug)) {
            setError('A config with that name already exists');
            return;
        }
        await createProxy(slug);
        router.push(`/http-hosts/${slug}`);
    }

    function onKeyDown(e: React.KeyboardEvent) {
        if (e.key === 'Enter') submit();
    }

    return (
        <Dialog open={open} title="New Advanced Config" onCancel={onClose}>
            <div className="flex flex-col gap-4">
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">Name</span>
                    <Input
                        ref={inputRef}
                        type="text"
                        value={name}
                        onChange={e => { setName(e.target.value); setError(''); }}
                        onKeyDown={onKeyDown}
                        placeholder="config-name"
                    />
                    {error && <span className="text-xs text-red-500">{error}</span>}
                </label>
                <div className="flex justify-end gap-2 pt-1">
                    <Button variant="outline" onClick={onClose}>Cancel</Button>
                    <Button variant="solid" onClick={submit} disabled={!name.trim()}>Create</Button>
                </div>
            </div>
        </Dialog>
    );
}

export default function AdvancedConfigsPage() {
    const [proxies, setProxies] = useState<HttpHostMeta[] | null>(null);
    const [toggling, setToggling] = useState<Record<string, boolean>>({});
    const [creating, setCreating] = useState(false);
    const [deletingProxy, setDeletingProxy] = useState<string | null>(null);
    const [deleting, setDeleting] = useState(false);
    const router = useRouter();
    const [defaults, setDefaults] = useState<Record<string, string[]>>({});

    useEffect(() => {
        listProxies().then(list => { setProxies(list); loadDefaultPairs(list.map(h => h.label), setDefaults); });
    }, []);

    async function handleToggle(label: string, next: boolean) {
        setToggling((prev: Record<string, boolean>) => ({ ...prev, [label]: true }));
        const meta = next ? await enableProxy(label) : await disableProxy(label);
        if (meta) setProxies((prev: HttpHostMeta[] | null) => prev?.map((p: HttpHostMeta) => p.label === label ? meta : p) ?? null);
        setToggling((prev: Record<string, boolean>) => ({ ...prev, [label]: false }));
    }

    async function confirmDelete() {
        if (!deletingProxy) return;
        setDeleting(true);
        await deleteProxy(deletingProxy);
        setProxies((prev: HttpHostMeta[] | null) => prev?.filter((p: HttpHostMeta) => p.label !== deletingProxy) ?? null);
        setDeletingProxy(null);
        setDeleting(false);
    }

    return (
        <div className="flex flex-col h-full bg-zinc-50 text-zinc-900">

            <Toolbar title="Advanced">
                <Button variant="solid" onClick={() => setCreating(true)}>New Advanced Config</Button>
            </Toolbar>

            <NewAdvancedConfigDialog open={creating} onClose={() => setCreating(false)} />

            <div className="flex-1 overflow-auto p-5">
                {proxies === null ? (
                    <div className="flex items-center justify-center h-32 text-sm text-zinc-500">
                        Loading…
                    </div>
                ) : proxies.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-48 gap-2">
                        <span className="text-sm text-zinc-500">No advanced configs yet.</span>
                        <Button variant="solid" onClick={() => setCreating(true)}>New Advanced Config</Button>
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
                            { key: 'label', label: 'Name', render: (_val, row) => <HostNameCell label={row.label} defaultPairs={defaults[row.label]} /> }
                        ]}
                        data={proxies}
                        rowKey={row => row.label}
                        actions={row => (
                            <RowMenu items={[
                                {
                                    label: 'Edit',
                                    icon: <Pencil size={14} strokeWidth={1.75} />,
                                    onClick: () => router.push(`/http-hosts/${row.label}`),
                                },
                                {
                                    label: 'Delete',
                                    icon: <Trash2 size={14} strokeWidth={1.75} />,
                                    variant: 'danger',
                                    onClick: () => setDeletingProxy(row.label),
                                },
                            ]} />
                        )}
                    />
                )}
            </div>

            <Dialog
                open={deletingProxy !== null}
                title={`Delete '${deletingProxy}'`}
                onCancel={() => !deleting && setDeletingProxy(null)}
            >
                <p className="text-sm text-zinc-600 mb-4">This cannot be undone.</p>
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setDeletingProxy(null)} disabled={deleting}>Cancel</Button>
                    <Button variant="solid" color="danger" onClick={confirmDelete} disabled={deleting}>
                        {deleting ? 'Deleting…' : 'Delete'}
                    </Button>
                </div>
            </Dialog>

        </div>
    );
}
