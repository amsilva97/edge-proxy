import Toolbar from '@/components/toolbar';
import AppConfigSection from './appConfigSection';
import AccountSection from './accountSection';
import NginxApplySection from './nginxApplySection';
import BackupsSection from './backupsSection';

export default function SettingsPage() {
    return (
        <div className="flex flex-col h-full bg-zinc-50 text-zinc-900">
            <Toolbar title="Settings" />
            <div className="flex-1 overflow-auto p-5">
                <div className="max-w-2xl flex flex-col gap-5">
                    <AppConfigSection />
                    <AccountSection />
                    <NginxApplySection />
                    <BackupsSection />
                </div>
            </div>
        </div>
    );
}
