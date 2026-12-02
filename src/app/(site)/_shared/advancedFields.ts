import { DEFAULT_QUICK_FLAGS, type QuickOptionFlags, parseNetworks, parseSize, parseTimeout, parseTls } from "./quickOptions";

// One list of the Advanced settings shared by the quick forms: which group each belongs to, what
// counts as "changed from the default", and how its value is validated. The forms pass the fields
// they support; the AdvancedSettings component and the helpers below do the rest.

export type AdvancedValues = Omit<QuickOptionFlags, 'httpsRedirect' | 'sendAuthHeader'>;
export type AdvancedField = keyof AdvancedValues;

export interface AdvancedGroup {
    id: string;
    label: string;
    fields: AdvancedField[];
}

export const ADVANCED_GROUPS: AdvancedGroup[] = [
    { id: 'server', label: 'Server', fields: ['defaultServer', 'tls', 'hsts', 'noIndex', 'compression'] },
    { id: 'access', label: 'Access', fields: ['allowedNetworks'] },
    { id: 'proxy', label: 'Proxy', fields: ['backendHttps', 'websocket', 'streaming', 'largeHeaders'] },
    { id: 'uploads', label: 'Uploads & timeouts', fields: ['maxUploadSize', 'uploadTimeout', 'streamUploads', 'readTimeout'] },
    { id: 'snippets', label: 'Snippets', fields: ['snippets'] },
];

/** Fields that only apply when the host has an SSL certificate. */
export const SSL_ONLY_FIELDS: AdvancedField[] = ['tls', 'hsts'];

/** The fields each quick form offers. */
export const PROXY_FIELDS: AdvancedField[] = ADVANCED_GROUPS.flatMap(g => g.fields);
export const STATIC_FIELDS: AdvancedField[] = ['defaultServer', 'tls', 'hsts', 'noIndex', 'compression', 'allowedNetworks', 'largeHeaders', 'snippets'];
export const REDIRECT_FIELDS: AdvancedField[] = ['defaultServer', 'tls'];

/** Fields visible right now: supported by the form, and SSL-only fields only when SSL is set. */
export function visibleFields(fields: AdvancedField[], hasSsl: boolean): AdvancedField[] {
    return fields.filter(f => hasSsl || !SSL_ONLY_FIELDS.includes(f));
}

/** True when the field differs from its default (snippets: any picked; text fields: anything typed). */
export function isAdvancedSet(field: AdvancedField, values: Partial<AdvancedValues>): boolean {
    const value = values[field];
    const fallback = DEFAULT_QUICK_FLAGS[field];
    if (value === undefined) return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'string') return value.trim() !== '' && value.trim().toLowerCase() !== String(fallback).toLowerCase();
    return value !== fallback;
}

/** The validation message for a text field, or null. */
export function advancedError(field: AdvancedField, values: Partial<AdvancedValues>): string | null {
    const value = values[field];
    if (typeof value !== 'string') return null;
    switch (field) {
        case 'tls': return parseTls(value).error;
        case 'readTimeout':
        case 'uploadTimeout': return parseTimeout(value).error;
        case 'maxUploadSize': return parseSize(value).error;
        case 'allowedNetworks': return parseNetworks(value).error;
        default: return null;
    }
}

export function countSet(fields: AdvancedField[], values: Partial<AdvancedValues>): number {
    return fields.filter(f => isAdvancedSet(f, values)).length;
}

/** Should the Advanced section open by itself (any visible field changed from its default)? */
export function hasAdvanced(fields: AdvancedField[], values: Partial<AdvancedValues>, hasSsl: boolean): boolean {
    return countSet(visibleFields(fields, hasSsl), values) > 0;
}

/** Blocks saving while any visible field holds a value nginx would refuse. */
export function hasAdvancedErrors(fields: AdvancedField[], values: Partial<AdvancedValues>, hasSsl: boolean): boolean {
    return visibleFields(fields, hasSsl).some(f => advancedError(f, values) !== null);
}

/** Only the given fields of `values`; everything else stays at its default (for forms that offer a subset). */
export function pickAdvanced(values: Partial<AdvancedValues>, fields: AdvancedField[]): Partial<AdvancedValues> {
    return Object.fromEntries(fields.filter(f => values[f] !== undefined).map(f => [f, values[f]]));
}
