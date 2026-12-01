import Toggle from '@/components/ui/toggle';

interface SendAuthHeaderFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Send Auth Header" switch shown under an Access Role picker on proxying quick forms. */
export default function SendAuthHeaderField({ checked, onChange }: SendAuthHeaderFieldProps) {
    return (
        <div className="flex flex-col gap-1.5">
            <Toggle checked={checked} onChange={onChange} label="Send Auth Header" />
            <span className="text-xs text-zinc-500">
                The app always receives the username in X-Remote-User.{' '}
                {checked
                    ? 'The full Authorization header, including the real password, is also forwarded.'
                    : 'The Authorization header is removed, so the app never sees the password.'}
            </span>
        </div>
    );
}
