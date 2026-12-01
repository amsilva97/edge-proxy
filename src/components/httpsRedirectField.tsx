import ToggleField from '@/components/ui/toggleField';

interface HttpsRedirectFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Redirect HTTP to HTTPS" switch, shown on quick forms once an SSL certificate is picked. */
export default function HttpsRedirectField({ checked, onChange }: HttpsRedirectFieldProps) {
    return (
        <ToggleField
            label="Redirect HTTP to HTTPS"
            checked={checked}
            onChange={onChange}
            hint={checked
                ? 'Adds a port 80 server that sends visitors to the https address.'
                : 'No port 80 server. Use this when another host already redirects all HTTP traffic.'}
        />
    );
}
