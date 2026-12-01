import Toggle from '@/components/ui/toggle';

interface ToggleFieldProps {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    /** Explanation under the switch; may depend on the current value. */
    hint?: string;
    disabled?: boolean;
}

/** A labelled switch with an optional explanation line, for form dialogs. */
export default function ToggleField({ label, checked, onChange, hint, disabled }: ToggleFieldProps) {
    return (
        <div className="flex flex-col gap-1.5">
            <Toggle checked={checked} onChange={onChange} label={label} disabled={disabled} />
            {hint && <span className="text-xs text-zinc-500">{hint}</span>}
        </div>
    );
}
