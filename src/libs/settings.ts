import fs from 'fs/promises';
import path from 'path';
import { DATA_ROOT } from './appPaths';

/**
 * What the app does with nginx after a change is written:
 *   reload  test the config (nginx -t), then reload nginx when the test passes
 *   test    test the config only; reload by hand when ready
 *   off     neither; test and reload by hand
 */
export type NginxApplyMode = 'reload' | 'test' | 'off';
export const NGINX_APPLY_MODES: readonly NginxApplyMode[] = ['reload', 'test', 'off'];

export interface AppSettings {
    nginxApply: NginxApplyMode;
}

export const DEFAULT_SETTINGS: AppSettings = { nginxApply: 'reload' };

export const settingsFile = (dataRoot: string = DATA_ROOT): string => path.join(dataRoot, 'settings.json');

export function isNginxApplyMode(value: unknown): value is NginxApplyMode {
    return typeof value === 'string' && (NGINX_APPLY_MODES as readonly string[]).includes(value);
}

/** Settings from the file; anything missing or not understood falls back to the default. */
export async function readSettingsAsync(dataRoot: string = DATA_ROOT): Promise<AppSettings> {
    const raw = await fs.readFile(settingsFile(dataRoot), 'utf8').catch(() => null);
    const parsed: unknown = raw === null ? null : (() => { try { return JSON.parse(raw); } catch { return null; } })();
    const stored = (parsed && typeof parsed === 'object' ? parsed : {}) as Partial<Record<keyof AppSettings, unknown>>;
    return {
        nginxApply: isNginxApplyMode(stored.nginxApply) ? stored.nginxApply : DEFAULT_SETTINGS.nginxApply,
    };
}

export async function writeSettingsAsync(settings: AppSettings, dataRoot: string = DATA_ROOT): Promise<void> {
    await fs.mkdir(dataRoot, { recursive: true });
    await fs.writeFile(settingsFile(dataRoot), JSON.stringify(settings, null, 2));
}
