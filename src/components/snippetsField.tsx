interface SnippetsFieldProps {
    options: string[];
    selected: string[];
    onChange: (selected: string[]) => void;
}

/** Checklist of saved snippets; each picked one is included in the host's server block. */
export default function SnippetsField({ options, selected, onChange }: SnippetsFieldProps) {
    // keep snippets the host already uses even if they no longer exist, so saving doesn't drop them silently
    const all = [...options, ...selected.filter(s => !options.includes(s))];

    function toggle(name: string, checked: boolean) {
        onChange(checked ? [...selected, name] : selected.filter(s => s !== name));
    }

    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-zinc-700">Snippets</span>
            {all.length === 0
                ? <span className="text-xs text-zinc-500">No snippets yet. Create them on the Snippets page.</span>
                : <div className="flex flex-col gap-1">
                    {all.map(name => (
                        <label key={name} className="flex items-center gap-2 text-sm text-zinc-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={selected.includes(name)}
                                onChange={e => toggle(name, e.target.checked)}
                                className="accent-brand"
                            />
                            {name}
                            {!options.includes(name) && <span className="text-xs text-red-500">(missing)</span>}
                        </label>
                    ))}
                </div>}
            <span className="text-xs text-zinc-500">
                Added to the server block before its locations. A snippet can hold extra locations, but not another <code>location /</code>.
            </span>
        </div>
    );
}
