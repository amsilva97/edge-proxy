import { useState, type ReactNode } from 'react';
import CollapsibleGroup from '@/components/ui/collapsibleGroup';
import DefaultServerField from '@/components/defaultServerField';
import TlsField from '@/components/tlsField';
import HstsField from '@/components/hstsField';
import NoIndexField from '@/components/noIndexField';
import CompressionField from '@/components/compressionField';
import AllowedNetworksField from '@/components/allowedNetworksField';
import BackendHttpsField from '@/components/backendHttpsField';
import WebsocketField from '@/components/websocketField';
import StreamingField from '@/components/streamingField';
import LargeHeadersField from '@/components/largeHeadersField';
import MaxUploadSizeField from '@/components/maxUploadSizeField';
import UploadTimeoutField from '@/components/uploadTimeoutField';
import StreamUploadsField from '@/components/streamUploadsField';
import ReadTimeoutField from '@/components/readTimeoutField';
import SnippetsField from '@/components/snippetsField';
import {
    ADVANCED_GROUPS, AdvancedField, AdvancedValues, countSet, visibleFields,
} from '@/app/(site)/_shared/advancedFields';
import { DEFAULT_QUICK_FLAGS } from '@/app/(site)/_shared/quickOptions';

interface AdvancedSettingsProps {
    /** The fields this form supports (see PROXY_FIELDS, STATIC_FIELDS, REDIRECT_FIELDS). */
    fields: AdvancedField[];
    values: Partial<AdvancedValues>;
    onChange: (patch: Partial<AdvancedValues>) => void;
    hasSsl: boolean;
    snippetOptions?: string[];
}

/** The Advanced section of the quick forms: the supported settings, grouped under headings that all start
 * collapsed. Only one group is open at a time, to keep the dialog short. */
export default function AdvancedSettings({ fields, values, onChange, hasSsl, snippetOptions = [] }: AdvancedSettingsProps) {
    const shown = visibleFields(fields, hasSsl);
    const v = { ...DEFAULT_QUICK_FLAGS, ...values };
    const [openGroup, setOpenGroup] = useState<string | null>(null);

    function render(field: AdvancedField): ReactNode {
        const set = <K extends AdvancedField>(key: K) => (value: AdvancedValues[K]) => onChange({ [key]: value } as Partial<AdvancedValues>);
        switch (field) {
            case 'defaultServer': return <DefaultServerField checked={v.defaultServer} onChange={set('defaultServer')} />;
            case 'tls': return <TlsField value={v.tls} onChange={set('tls')} />;
            case 'hsts': return <HstsField checked={v.hsts} onChange={set('hsts')} />;
            case 'noIndex': return <NoIndexField checked={v.noIndex} onChange={set('noIndex')} />;
            case 'compression': return <CompressionField checked={v.compression} onChange={set('compression')} />;
            case 'allowedNetworks': return <AllowedNetworksField value={v.allowedNetworks} onChange={set('allowedNetworks')} />;
            case 'backendHttps': return <BackendHttpsField checked={v.backendHttps} onChange={set('backendHttps')} />;
            case 'websocket': return <WebsocketField checked={v.websocket} onChange={set('websocket')} />;
            case 'streaming': return <StreamingField checked={v.streaming} onChange={set('streaming')} />;
            case 'largeHeaders': return <LargeHeadersField checked={v.largeHeaders} onChange={set('largeHeaders')} />;
            case 'maxUploadSize': return <MaxUploadSizeField value={v.maxUploadSize} onChange={set('maxUploadSize')} />;
            case 'uploadTimeout': return <UploadTimeoutField value={v.uploadTimeout} onChange={set('uploadTimeout')} />;
            case 'streamUploads': return <StreamUploadsField checked={v.streamUploads} onChange={set('streamUploads')} />;
            case 'readTimeout': return <ReadTimeoutField value={v.readTimeout} onChange={set('readTimeout')} />;
            case 'snippets': return <SnippetsField options={snippetOptions} selected={v.snippets} onChange={set('snippets')} />;
        }
    }

    return (
        <div className="flex flex-col gap-4 border-t border-zinc-200 pt-4">
            {ADVANCED_GROUPS.map(group => {
                const groupFields = group.fields.filter(f => shown.includes(f));
                if (groupFields.length === 0) return null;
                const count = countSet(groupFields, values);
                return (
                    <CollapsibleGroup key={group.id} label={group.label} count={count}
                        open={openGroup === group.id} onToggle={() => setOpenGroup(g => g === group.id ? null : group.id)}>
                        {groupFields.map(f => <div key={f}>{render(f)}</div>)}
                    </CollapsibleGroup>
                );
            })}
        </div>
    );
}
