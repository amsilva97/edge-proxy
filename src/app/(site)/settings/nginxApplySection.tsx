'use client'

import { useEffect, useState } from 'react';
import { GetSettingsAsync, SaveNginxApplyModeAsync } from '@/libs/settings.actions';
import type { NginxApplyMode } from '@/libs/settings';
import Section, { StatusText } from './section';

const OPTIONS: { mode: NginxApplyMode; label: string; hint: string }[] = [
    { mode: 'reload', label: 'Test and reload', hint: 'Runs nginx -t, and reloads nginx only when the test passes.' },
    { mode: 'test', label: 'Test only', hint: 'Runs nginx -t. Changes go live when you reload from the banner.' },
    { mode: 'off', label: 'Do nothing', hint: 'Writes the files only. Test and reload yourself.' },
];

/** What happens to nginx after the app writes a change. */
export default function NginxApplySection() {
    const [mode, setMode] = useState<NginxApplyMode | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        GetSettingsAsync().then(r => r.ok ? setMode(r.value.nginxApply) : setError(r.error));
    }, []);

    async function choose(next: NginxApplyMode) {
        const previous = mode;
        setMode(next);
        setError(null);
        setMessage(null);
        const result = await SaveNginxApplyModeAsync(next);
        if (result.ok) setMessage('Saved');
        else { setMode(previous); setError(result.error); }
    }

    return (
        <Section title="Nginx" description="After a host, certificate, snippet or role is saved, enabled, disabled or deleted. A failed test is shown at the top of every page, and nginx keeps running its previous config.">
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="After a change">
                {OPTIONS.map(o => (
                    <label key={o.mode} className="flex items-start gap-2 cursor-pointer">
                        <input
                            type="radio"
                            name="nginx-apply"
                            className="mt-1 accent-brand"
                            checked={mode === o.mode}
                            disabled={mode === null}
                            onChange={() => choose(o.mode)}
                        />
                        <span className="flex flex-col">
                            <span className="text-sm font-medium text-zinc-700">{o.label}</span>
                            <span className="text-xs text-zinc-400">{o.hint}</span>
                        </span>
                    </label>
                ))}
            </div>
            <StatusText error={error} message={message} />
        </Section>
    );
}
