import ToggleField from '@/components/ui/toggleField';

interface Props {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Backend uses HTTPS" switch for the advanced section. */
export default function BackendHttpsField({ checked, onChange }: Props) {
    return <ToggleField label="Backend uses HTTPS" checked={checked} onChange={onChange} hint="Connects to the app over https, for apps that only serve https (Proxmox, UniFi, TrueNAS). Self-signed certificates are accepted: nginx does not check the app's certificate." />;
}
