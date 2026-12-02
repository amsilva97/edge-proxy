import ToggleField from '@/components/ui/toggleField';

interface LargeHeadersFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Large headers" switch for proxying quick forms (advanced section). */
export default function LargeHeadersField({ checked, onChange }: LargeHeadersFieldProps) {
    return (
        <ToggleField
            label="Large headers"
            checked={checked}
            onChange={onChange}
            hint="Bigger header buffers, for apps that send large cookies or tokens (login systems such as Keycloak). Uses more memory per connection."
        />
    );
}
