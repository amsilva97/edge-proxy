import { ChevronDown, ChevronRight } from 'lucide-react';

interface AdvancedToggleProps {
    open: boolean;
    onToggle: () => void;
}

/** Small borderless "Advanced" button that shows or hides a form's advanced section. */
export default function AdvancedToggle({ open, onToggle }: AdvancedToggleProps) {
    const Icon = open ? ChevronDown : ChevronRight;
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-xs text-zinc-400 hover:text-zinc-600 transition-colors cursor-pointer"
        >
            <Icon size={12} strokeWidth={2} />
            Advanced
        </button>
    );
}
