import ToggleField from '@/components/ui/toggleField';

interface StreamingFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Streaming" switch: proxy_buffering off. */
export default function StreamingField({ checked, onChange }: StreamingFieldProps) {
    return (
        <ToggleField
            label="Streaming"
            checked={checked}
            onChange={onChange}
            hint="Passes the app's replies to the visitor as they arrive instead of collecting them first. For video, live feeds and large downloads. Off suits normal sites: a slow visitor then doesn't keep the app busy."
        />
    );
}
