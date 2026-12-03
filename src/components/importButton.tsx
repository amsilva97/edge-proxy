"use client";

import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { EdgeProxy } from "@/libs/edgeProxy";
import { hostHref } from "@/libs/hostRoutes";
import Dialog from "@/components/dialog";
import Button from "@/components/ui/button";
import Input from "@/components/ui/input";
import { FOOTER_BTN, FOOTER_ICON, FOOTER_IDLE } from "@/components/sidebarFooter";

const textareaCls = "h-48 w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm font-mono text-zinc-900 placeholder:text-zinc-400 outline-none resize-none transition-[border-color,box-shadow] focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:opacity-50 disabled:cursor-not-allowed";

function errorMessage(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

function ImportDialog({ onClose }: { onClose: () => void }) {
    const [name, setName] = useState("");
    const [config, setConfig] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const nameRef = useRef<HTMLInputElement>(null);

    async function submit() {
        const slug = name.trim();
        if (!slug || !config.trim()) return;
        setBusy(true);
        setError("");
        try {
            const meta = await EdgeProxy.ImportHttpHostAsync(slug, config);
            // full load: the target page reads its list on mount, and may be the page we're on
            window.location.assign(hostHref(meta.type, slug));
        } catch (err: unknown) {
            setError(errorMessage(err));
            setBusy(false);
        }
    }

    const canSubmit = !busy && !!name.trim() && !!config.trim();

    return (
        <Dialog open title="Import nginx config" onCancel={busy ? undefined : onClose}>
            <div className="flex flex-col gap-4">
                <p className="text-sm text-zinc-600">
                    Saves the config to sites-available as a new <strong>disabled</strong>{" "}host, then runs Sync so it
                    gets the quick type that reproduces it (Proxy, Redirect, …) or Advanced. You&apos;re taken to it
                    afterwards; enable it there when it looks right.
                </p>
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">Name</span>
                    <Input
                        ref={nameRef}
                        autoFocus
                        type="text"
                        value={name}
                        onChange={e => { setName(e.target.value); setError(""); }}
                        placeholder="my-host"
                        disabled={busy}
                        className="w-full"
                    />
                </label>
                <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium text-zinc-700">Config</span>
                    <textarea
                        value={config}
                        onChange={e => { setConfig(e.target.value); setError(""); }}
                        placeholder="Paste your nginx config here…"
                        className={textareaCls}
                        disabled={busy}
                    />
                </label>
                {error && <span className="text-xs text-red-500">{error}</span>}
                <div className="flex justify-end gap-2 pt-1">
                    <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
                    <Button variant="solid" onClick={submit} disabled={!canSubmit}>
                        {busy ? "Importing…" : "Import"}
                    </Button>
                </div>
            </div>
        </Dialog>
    );
}

/** Sidebar footer button that imports a pasted nginx config and opens the new host */
export default function ImportButton() {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button onClick={() => setOpen(true)} title="Import" aria-label="Import" className={`${FOOTER_BTN} ${FOOTER_IDLE}`}>
                <Download {...FOOTER_ICON} />
            </button>
            {open && <ImportDialog onClose={() => setOpen(false)} />}
        </>
    );
}
