import ValidatedTextField from '@/components/ui/validatedTextField';
import { parseNetworks } from '@/app/(site)/_shared/quickOptions';

interface AllowedNetworksFieldProps {
    value: string;
    onChange: (value: string) => void;
}

/** "Allowed networks" field: allow <each>; deny all. Blank allows everyone. */
export default function AllowedNetworksField({ value, onChange }: AllowedNetworksFieldProps) {
    return (
        <ValidatedTextField
            label="Allowed networks"
            value={value}
            onChange={onChange}
            error={parseNetworks(value).error}
            placeholder="10.0.0.0/8, 100.64.0.0/10"
            hint="Only these addresses or ranges can reach the site; everyone else gets 403. Blank allows everyone. Behind Cloudflare, nginx must be set up to see visitors' real addresses."
        />
    );
}
