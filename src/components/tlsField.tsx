import Input from '@/components/ui/input';
import { parseTls } from '@/app/(site)/_shared/quickOptions';

interface TlsFieldProps {
    value: string;
    onChange: (value: string) => void;
}

/** "TLS" text field for the advanced section: "default" or a list such as "TLSv1.2 TLSv1.3". */
export default function TlsField({ value, onChange }: TlsFieldProps) {
    const { error } = parseTls(value);
    return (
        <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-zinc-700">TLS</span>
            <Input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder="default" />
            {error
                ? <span className="text-xs text-red-500">{error}</span>
                : <span className="text-xs text-zinc-500">
                    &quot;default&quot; uses nginx&apos;s own setting (TLS 1.2 and 1.3 on current nginx). Or list versions, e.g. TLSv1.2 TLSv1.3.
                    The default site on a port decides the versions that port accepts.
                </span>}
        </label>
    );
}
