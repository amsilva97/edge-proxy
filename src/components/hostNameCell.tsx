import Chip from '@/components/ui/chip';
import { pairLabel } from '@/app/(site)/_shared/defaultServer';

interface HostNameCellProps {
    label: string;
    /** Address:port pairs this host is the default server for. */
    defaultPairs?: string[];
}

/** Host name for list tables, with a "Default" tag when the host is a default server. */
export default function HostNameCell({ label, defaultPairs = [] }: HostNameCellProps) {
    return (
        <span className="inline-flex items-center gap-2">
            {label}
            {defaultPairs.length > 0 && (
                <span title={`Default server on ${defaultPairs.map(pairLabel).join(', ')}`}>
                    <Chip label={`Default ${defaultPairs.map(pairLabel).join(' ')}`} color="brand" />
                </span>
            )}
        </span>
    );
}
