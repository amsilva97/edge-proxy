import type { KeyboardEvent } from 'react';

export type UrlScheme = 'http' | 'https';

interface SchemeUrlInputProps {
    scheme: UrlScheme;
    onSchemeChange: (scheme: UrlScheme) => void;
    value: string;
    onChange: (value: string) => void;
    onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
    placeholder?: string;
}

/**
 * Text input with an http:// / https:// picker in front. Pasting a full URL moves its scheme
 * into the picker, so the field only ever holds host + path.
 */
export default function SchemeUrlInput({ scheme, onSchemeChange, value, onChange, onKeyDown, placeholder }: SchemeUrlInputProps) {
    function handleChange(next: string) {
        const match = next.match(/^\s*(https?):\/\/(.*)$/i);
        if (!match) return onChange(next);
        onSchemeChange(match[1].toLowerCase() as UrlScheme);
        onChange(match[2]);
    }

    return (
        <div className="flex items-stretch rounded-md border border-zinc-300 focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/20 overflow-hidden">
            <select
                value={scheme}
                onChange={e => onSchemeChange(e.target.value as UrlScheme)}
                aria-label="Scheme"
                className="bg-zinc-50 pl-2 pr-1 text-sm text-zinc-600 border-r border-zinc-300 outline-none cursor-pointer"
            >
                <option value="https">https://</option>
                <option value="http">http://</option>
            </select>
            <input
                type="text"
                value={value}
                onChange={e => handleChange(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={placeholder}
                className="flex-1 min-w-0 px-3 py-1.5 text-sm bg-white text-zinc-900 placeholder:text-zinc-400 outline-none"
            />
        </div>
    );
}
