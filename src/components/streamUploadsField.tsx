import ToggleField from '@/components/ui/toggleField';

interface StreamUploadsFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Stream uploads" switch: proxy_request_buffering off. */
export default function StreamUploadsField({ checked, onChange }: StreamUploadsFieldProps) {
    return (
        <ToggleField
            label="Stream uploads"
            checked={checked}
            onChange={onChange}
            hint="Passes uploads straight to the app as they arrive, instead of saving the whole file on the nginx server first. Good for very large files."
        />
    );
}
