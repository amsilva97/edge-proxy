import ValidatedTextField from '@/components/ui/validatedTextField';
import { parseTls } from '@/app/(site)/_shared/quickOptions';

interface TlsFieldProps {
    value: string;
    onChange: (value: string) => void;
}

/** "TLS" text field for the advanced section: "default" or a list such as "TLSv1.2 TLSv1.3". */
export default function TlsField({ value, onChange }: TlsFieldProps) {
    return (
        <ValidatedTextField
            label="TLS"
            value={value}
            onChange={onChange}
            error={parseTls(value).error}
            placeholder="default"
            hint={'"default" uses nginx\'s own setting (TLS 1.2 and 1.3 on current nginx). Or list versions, e.g. TLSv1.2 TLSv1.3. The default site on a port decides the versions that port accepts.'}
        />
    );
}
