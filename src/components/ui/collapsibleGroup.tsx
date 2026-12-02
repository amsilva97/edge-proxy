import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';

interface CollapsibleGroupProps {
    label: string;
    /** Shown next to the label when above zero (e.g. how many settings are changed). */
    count?: number;
    /** Starts open (decided once, when the group first appears). */
    defaultOpen?: boolean;
    children: ReactNode;
}

/** A small heading that shows or hides its content. */
export default function CollapsibleGroup({ label, count = 0, defaultOpen = false, children }: CollapsibleGroupProps) {
    const [open, setOpen] = useState(defaultOpen);
    const Icon = open ? ChevronDown : ChevronRight;
    return (
        <div className="flex flex-col gap-3">
            <button
                type="button"
                onClick={() => setOpen(v => !v)}
                aria-expanded={open}
                className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500 hover:text-zinc-700 cursor-pointer w-fit"
            >
                <Icon size={14} strokeWidth={2} />
                {label}
                {count > 0 && <span className="rounded-full bg-brand/15 text-brand px-1.5 py-px text-[10px] font-medium normal-case tracking-normal">{count}</span>}
            </button>
            {open && <div className="flex flex-col gap-4 pl-5">{children}</div>}
        </div>
    );
}
