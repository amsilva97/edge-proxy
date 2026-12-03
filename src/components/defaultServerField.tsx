import ToggleField from '@/components/ui/toggleField';

interface DefaultServerFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Default server" switch for quick forms (advanced section). */
export default function DefaultServerField({ checked, onChange }: DefaultServerFieldProps) {
    return (
        <ToggleField
            label="Default server"
            checked={checked}
            onChange={onChange}
            hint="Answers every request on this port whose name no other host matches. Only one host can be the default per address and port."
        />
    );
}
