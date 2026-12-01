import ToggleField from '@/components/ui/toggleField';

interface WebsocketFieldProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
}

/** "Websocket" switch for proxying quick forms (advanced section). */
export default function WebsocketField({ checked, onChange }: WebsocketFieldProps) {
    return (
        <ToggleField
            label="Websocket"
            checked={checked}
            onChange={onChange}
            hint="Lets the app open websocket connections (live updates, terminals, chat). Needed by apps such as Home Assistant, Jellyfin and GitLab."
        />
    );
}
