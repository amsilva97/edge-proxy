import ToggleField from '@/components/ui/toggleField';

interface Props {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "HSTS" switch for the advanced section. */
export default function HstsField({ checked, onChange }: Props) {
    return <ToggleField label="HSTS" checked={checked} onChange={onChange} hint="Tells browsers to always use https for this site for a year, even if someone types http://. Turn it on only once https works reliably." />;
}
