import ToggleField from '@/components/ui/toggleField';

interface Props {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Compression" switch for the advanced section. */
export default function CompressionField({ checked, onChange }: Props) {
    return <ToggleField label="Compression" checked={checked} onChange={onChange} hint="Compresses text replies (pages, CSS, JavaScript, JSON) so they load faster, including for visitors coming through Cloudflare." />;
}
