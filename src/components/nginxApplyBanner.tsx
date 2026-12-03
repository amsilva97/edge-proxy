'use client'

import { useState, useTransition } from 'react';
import { AlertTriangle, XCircle } from 'lucide-react';
import { ApplyNginxNowAsync, DismissNginxCheckAsync } from '@/libs/settings.actions';
import type { NginxApplyState } from '@/libs/nginxApply';
import Button from '@/components/ui/button';

/**
 * Shown above every page while a change is not live: red when nginx -t (or the reload) failed,
 * amber when the setting leaves the reload to you. The layout re-renders it after each change.
 */
export default function NginxApplyBanner({ state }: { state: NginxApplyState }) {
    const [isPending, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);
    const failed = state.lastCheck !== null && !state.lastCheck.ok;
    if (!failed && !state.pending) return null;

    function act(action: () => Promise<{ ok: boolean; error?: string }>) {
        setError(null);
        startTransition(async () => {
            const result = await action();
            if (!result.ok) setError(result.error ?? 'Failed');
        });
    }

    const tone = failed ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800';
    const Icon = failed ? XCircle : AlertTriangle;
    const title = failed
        ? 'nginx rejected the last change, so it is still running the previous config.'
        : state.lastCheck?.ok
            ? 'The config test passed, but the change isn’t live until nginx reloads.'
            : 'Saved changes aren’t live until nginx is tested and reloaded.';

    return (
        <div className={`shrink-0 border-b px-5 py-2.5 flex flex-col gap-2 ${tone}`} role="status">
            <div className="flex items-center gap-2">
                <Icon size={15} strokeWidth={1.75} className="shrink-0" />
                <span className="text-sm flex-1">{title}</span>
                {error && <span className="text-xs text-red-700">{error}</span>}
                {failed && (
                    <Button size="sm" variant="outline" color="danger" disabled={isPending} onClick={() => act(DismissNginxCheckAsync)}>
                        Hide
                    </Button>
                )}
                <Button size="sm" variant="solid" color={failed ? 'danger' : 'brand'} disabled={isPending} onClick={() => act(ApplyNginxNowAsync)}>
                    {isPending ? 'Working…' : 'Test and reload'}
                </Button>
            </div>
            {failed && state.lastCheck?.output && (
                <pre className="text-xs whitespace-pre-wrap break-words font-mono bg-white/60 rounded px-2 py-1.5 max-h-40 overflow-auto">
                    {state.lastCheck.output}
                </pre>
            )}
        </div>
    );
}
