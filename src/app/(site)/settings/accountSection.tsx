'use client'

import { useEffect, useState } from 'react';
import { changeCredentials, getAdminUsername } from '@/libs/auth.actions';
import Button from '@/components/ui/button';
import Input from '@/components/ui/input';
import Section, { Field, StatusText } from './section';

/** Changes the admin's username and password. */
export default function AccountSection() {
    const [username, setUsername] = useState('');
    const [current, setCurrent] = useState('');
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [message, setMessage] = useState<string | null>(null);

    useEffect(() => {
        getAdminUsername().then(name => setUsername(name ?? ''));
    }, []);

    const mismatch = confirm.length > 0 && confirm !== password;
    const canSave = !busy && !!current && !!username.trim() && password === confirm;

    async function handleSave(e: React.SyntheticEvent) {
        e.preventDefault();
        if (!canSave) return;
        setBusy(true);
        setError(null);
        setMessage(null);
        const result = await changeCredentials(current, username, password);
        setBusy(false);
        if (result?.error) {
            setError(result.error);
            return;
        }
        setCurrent('');
        setPassword('');
        setConfirm('');
        setMessage('Account saved');
    }

    return (
        <Section title="Account" description="The login for this app. You stay signed in after changing it.">
            <form onSubmit={handleSave} className="flex flex-col gap-3">
                <Field label="Username">
                    <Input type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" className="w-full" />
                </Field>
                <Field label="New password" hint="Leave empty to keep the current password.">
                    <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="w-full" />
                </Field>
                <Field label="Confirm new password">
                    <Input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" className="w-full" />
                </Field>
                {mismatch && <span className="text-xs text-red-600">Passwords don&apos;t match.</span>}
                <Field label="Current password" hint="Needed to save any change.">
                    <Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" className="w-full" />
                </Field>
                <div className="flex items-center justify-end gap-3">
                    <StatusText error={error} message={message} />
                    <Button type="submit" variant="solid" disabled={!canSave}>{busy ? 'Saving…' : 'Save account'}</Button>
                </div>
            </form>
        </Section>
    );
}
