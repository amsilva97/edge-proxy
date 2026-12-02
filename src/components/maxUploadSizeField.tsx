import ValidatedTextField from '@/components/ui/validatedTextField';
import { parseSize } from '@/app/(site)/_shared/quickOptions';

interface MaxUploadSizeFieldProps {
    value: string;
    onChange: (value: string) => void;
}

/** "Max upload size" field: client_max_body_size. Blank keeps nginx's 1 MB; 0 = no limit. */
export default function MaxUploadSizeField({ value, onChange }: MaxUploadSizeFieldProps) {
    return (
        <ValidatedTextField
            label="Max upload size"
            value={value}
            onChange={onChange}
            error={parseSize(value).error}
            placeholder="1m"
            hint="Largest upload nginx accepts. Blank keeps nginx's 1 MB (bigger uploads fail with error 413). 0 means no limit, or e.g. 50m, 2g."
        />
    );
}
