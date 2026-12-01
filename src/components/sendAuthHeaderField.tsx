import ToggleField from '@/components/ui/toggleField';

interface SendAuthHeaderFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Send Auth Header" switch shown under an Access Role picker on proxying quick forms. */
export default function SendAuthHeaderField({ checked, onChange }: SendAuthHeaderFieldProps) {
    return (
        <ToggleField
            label="Send Auth Header"
            checked={checked}
            onChange={onChange}
            hint={'The app always receives the username in X-Remote-User. ' + (checked
                ? 'The full Authorization header, including the real password, is also forwarded.'
                : 'The Authorization header is removed, so the app never sees the password.')}
        />
    );
}
