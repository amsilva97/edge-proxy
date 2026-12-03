'use client'

import { useEffect, useState, useTransition } from 'react';
import { AppEnv } from '@/libs/appEnv';
import Button from '@/components/ui/button';
import Input from '@/components/ui/input';
import Section, { Field, StatusText } from './section';

const SAVED_MESSAGE_MS = 2000;

/** The server's port and the nginx folder, kept in .env.local. */
export default function AppConfigSection() {
    const [config, setConfig] = useState<Record<string, string> | null>(null);
    const [isPending, startTransition] = useTransition();
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        AppEnv.LoadEnvAsync().then(setConfig);
    }, []);

    function handleSave() {
        if (!config) return;
        setError(null);
        startTransition(async () => {
            try {
                await AppEnv.SaveEnvAsync(config);
                setSaved(true);
                setTimeout(() => setSaved(false), SAVED_MESSAGE_MS);
            } catch {
                setError('Saving failed.');
            }
        });
    }

    return (
        <Section title="App Config" description="Kept in .env.local. Both need a restart of the app to take effect.">
            {config ? (
                <>
                    <Field label="Port" hint="Port the server listens on.">
                        <Input
                            type="number"
                            value={config['NEXT_PUBLIC_PORT'] ?? ''}
                            onChange={(e) => setConfig({ ...config, NEXT_PUBLIC_PORT: e.target.value })}
                            placeholder="3000"
                            className="w-full"
                        />
                    </Field>
                    <Field label="Nginx base path" hint="Root directory of your nginx installation (e.g. /etc/nginx).">
                        <Input
                            type="text"
                            value={config['NEXT_PUBLIC_NGINX_PATH'] ?? ''}
                            onChange={(e) => setConfig({ ...config, NEXT_PUBLIC_NGINX_PATH: e.target.value })}
                            placeholder="/etc/nginx"
                            className="w-full"
                        />
                    </Field>
                    <div className="flex items-center justify-end gap-3">
                        <StatusText error={error} message={saved ? 'Saved' : null} />
                        <Button variant="solid" onClick={handleSave} disabled={isPending}>
                            {isPending ? 'Saving…' : 'Save'}
                        </Button>
                    </div>
                </>
            ) : (
                <span className="text-sm text-zinc-400">Loading…</span>
            )}
        </Section>
    );
}
