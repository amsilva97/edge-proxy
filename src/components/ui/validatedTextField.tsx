import type { ReactNode } from 'react';
import Input from '@/components/ui/input';

interface ValidatedTextFieldProps {
    label: string;
    value: string;
    onChange: (value: string) => void;
    /** Shown in red instead of the hint when set. */
    error: string | null;
    hint: ReactNode;
    placeholder?: string;
}

/** A labelled text input with a hint line that turns into an error message when the value is invalid. */
export default function ValidatedTextField({ label, value, onChange, error, hint, placeholder }: ValidatedTextFieldProps) {
    return (
        <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-zinc-700">{label}</span>
            <Input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} />
            {error
                ? <span className="text-xs text-red-500">{error}</span>
                : <span className="text-xs text-zinc-500">{hint}</span>}
        </label>
    );
}
