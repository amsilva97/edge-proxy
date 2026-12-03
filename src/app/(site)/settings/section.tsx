interface SectionProps {
    title: string;
    description?: string;
    children: React.ReactNode;
}

/** One headed group on the Settings page. */
export default function Section({ title, description, children }: SectionProps) {
    return (
        <section className="flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-4">
            <div className="flex flex-col gap-0.5">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{title}</h2>
                {description && <p className="text-xs text-zinc-400">{description}</p>}
            </div>
            {children}
        </section>
    );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
    return (
        <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-zinc-700">{label}</span>
            {children}
            {hint && <span className="text-xs text-zinc-400">{hint}</span>}
        </label>
    );
}

export function StatusText({ error, message }: { error?: string | null; message?: string | null }) {
    if (error) return <span className="text-xs text-red-600">{error}</span>;
    if (message) return <span className="text-xs text-emerald-700">{message}</span>;
    return null;
}
