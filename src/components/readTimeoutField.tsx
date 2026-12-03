import ValidatedTextField from '@/components/ui/validatedTextField';
import { parseTimeout } from '@/app/(site)/_shared/quickOptions';

interface ReadTimeoutFieldProps {
    value: string;
    onChange: (value: string) => void;
}

/** "Read timeout" field for the advanced section: blank keeps nginx's 60s. */
export default function ReadTimeoutField({ value, onChange }: ReadTimeoutFieldProps) {
    return (
        <ValidatedTextField
            label="Read timeout"
            value={value}
            onChange={onChange}
            error={parseTimeout(value).error}
            placeholder="60s"
            hint="How long nginx waits for the app to reply before giving up. Blank keeps nginx's 60s. Raise it for streaming or slow jobs, e.g. 600s."
        />
    );
}
