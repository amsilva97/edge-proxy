import { ArrowDown, ArrowUp, X } from 'lucide-react';

interface SnippetsFieldProps {
    options: string[];
    selected: string[];
    onChange: (selected: string[]) => void;
}

/** Saved snippets the host includes, in order: pick one from the list to add it, reorder or remove it below. */
export default function SnippetsField({ options, selected, onChange }: SnippetsFieldProps) {
    const available = options.filter(o => !selected.includes(o));

    function move(index: number, by: number) {
        const next = [...selected];
        [next[index], next[index + by]] = [next[index + by], next[index]];
        onChange(next);
    }

    const iconButton = 'p-1 rounded text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer disabled:cursor-default';

    return (
        <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-zinc-700">Snippets</span>
            {options.length === 0 && selected.length === 0
                ? <span className="text-xs text-zinc-500">No snippets yet. Create them on the Snippets page.</span>
                : <select
                    value=""
                    onChange={e => e.target.value && onChange([...selected, e.target.value])}
                    disabled={available.length === 0}
                    aria-label="Add snippet"
                    className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm bg-white text-zinc-900 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:text-zinc-400"
                >
                    <option value="">{available.length ? 'Add a snippet…' : 'All snippets added'}</option>
                    {available.map(name => <option key={name} value={name}>{name}</option>)}
                </select>}
            {selected.length > 0 && (
                <ol className="flex flex-col rounded-md border border-zinc-200 divide-y divide-zinc-100">
                    {selected.map((name, i) => (
                        <li key={name} className="flex items-center gap-1 pl-3 pr-1 py-1 text-sm text-zinc-700">
                            <span className="text-xs text-zinc-400 w-4">{i + 1}</span>
                            <span className="flex-1 truncate">{name}</span>
                            {/* kept even if the snippet no longer exists, so saving doesn't drop it silently */}
                            {!options.includes(name) && <span className="text-xs text-red-500">(missing)</span>}
                            <button type="button" className={iconButton} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${name} up`}><ArrowUp size={14} /></button>
                            <button type="button" className={iconButton} onClick={() => move(i, 1)} disabled={i === selected.length - 1} aria-label={`Move ${name} down`}><ArrowDown size={14} /></button>
                            <button type="button" className={iconButton} onClick={() => onChange(selected.filter(s => s !== name))} aria-label={`Remove ${name}`}><X size={14} /></button>
                        </li>
                    ))}
                </ol>
            )}
            <span className="text-xs text-zinc-500">
                Included in the server block in this order, before its locations. A snippet can hold extra locations, but not another <code>location /</code>.
            </span>
        </div>
    );
}
