import Input from '@/components/ui/input';
import { parseTimeout } from '@/app/(site)/_shared/quickOptions';

interface ReadTimeoutFieldProps {
    value: string;
    onChange: (value: string) => void;
}

/** "Read timeout" field for the advanced section: blank keeps nginx's 60s. */
export default function ReadTimeoutField({ value, onChange }: ReadTimeoutFieldProps) {
    const { error } = parseTimeout(value);
    return (
        <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-zinc-700">Read timeout</span>
            <Input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder="60s" />
            {error
                ? <span className="text-xs text-red-500">{error}</span>
                : <span className="text-xs text-zinc-500">
                    How long nginx waits for the app to reply before giving up. Blank keeps nginx&apos;s 60s.
                    Raise it for streaming or slow jobs, e.g. 600s.
                </span>}
        </label>
    );
}
