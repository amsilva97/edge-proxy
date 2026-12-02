import ToggleField from '@/components/ui/toggleField';

interface NoIndexFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "No search indexing" switch: X-Robots-Tag noindex, nofollow. */
export default function NoIndexField({ checked, onChange }: NoIndexFieldProps) {
    return (
        <ToggleField
            label="No search indexing"
            checked={checked}
            onChange={onChange}
            hint="Asks search engines not to list this site or follow its links. For private sites."
        />
    );
}
