import ValidatedTextField from '@/components/ui/validatedTextField';
import { parseTimeout } from '@/app/(site)/_shared/quickOptions';

interface UploadTimeoutFieldProps {
    value: string;
    onChange: (value: string) => void;
}

/** "Upload timeout" field: client_body_timeout + proxy_send_timeout. Blank keeps nginx's 60s. */
export default function UploadTimeoutField({ value, onChange }: UploadTimeoutFieldProps) {
    return (
        <ValidatedTextField
            label="Upload timeout"
            value={value}
            onChange={onChange}
            error={parseTimeout(value).error}
            placeholder="60s"
            hint="How long nginx waits while an upload comes in from the visitor and goes on to the app. Blank keeps nginx's 60s. Raise it for large or slow uploads, e.g. 1h."
        />
    );
}
