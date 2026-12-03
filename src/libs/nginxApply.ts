import fs from 'fs/promises';
import path from 'path';
import { execFile } from 'child_process';
import { revalidatePath } from 'next/cache';
import { DATA_ROOT } from './appPaths';
import { NginxApplyMode, readSettingsAsync } from './settings';

/**
 * Runs after the app writes to the nginx folder. Depending on the "After a change" setting it tests
 * the config and reloads nginx. A failed test means no reload, so nginx keeps running the config it
 * had. The outcome is kept in data/nginx-apply.json and shown as a banner on every page until the
 * change is live.
 */
export interface NginxCheck {
    ok: boolean;
    output: string;
    at: string;
    reloaded: boolean;
}

export interface NginxApplyState {
    /** Changes were written that nginx is not running yet */
    pending: boolean;
    lastCheck: NginxCheck | null;
}

export interface NginxRunResult {
    ok: boolean;
    output: string;
}

export type NginxRunner = (args: string[]) => Promise<NginxRunResult>;

export interface ApplyOptions {
    dataRoot?: string;
    run?: NginxRunner;
    /** Test and reload whatever the setting says (the banner's and the Nginx page's Reload) */
    force?: boolean;
    now?: Date;
}

const EMPTY_STATE: NginxApplyState = { pending: false, lastCheck: null };
const stateFile = (dataRoot: string) => path.join(dataRoot, 'nginx-apply.json');

/** nginx writes its test results to stderr, so both streams are kept. */
export const runNginx: NginxRunner = (args) => new Promise(resolve => {
    execFile('nginx', args, (err, stdout, stderr) => {
        const output = [stderr, stdout].map(s => String(s ?? '').trim()).filter(Boolean).join('\n');
        resolve({ ok: !err, output: output || (err ? err.message : '') });
    });
});

export async function readNginxApplyStateAsync(dataRoot: string = DATA_ROOT): Promise<NginxApplyState> {
    try {
        const parsed = JSON.parse(await fs.readFile(stateFile(dataRoot), 'utf8')) as Partial<NginxApplyState>;
        return { pending: parsed.pending === true, lastCheck: parsed.lastCheck ?? null };
    } catch {
        return EMPTY_STATE;
    }
}

async function writeStateAsync(dataRoot: string, state: NginxApplyState): Promise<NginxApplyState> {
    await fs.mkdir(dataRoot, { recursive: true });
    await fs.writeFile(stateFile(dataRoot), JSON.stringify(state, null, 2));
    // refreshes the banner in the layout after the server action that made the change
    try { revalidatePath('/', 'layout'); } catch { /* not inside a Next.js request (tests) */ }
    return state;
}

async function checkAsync(mode: NginxApplyMode, run: NginxRunner, at: string): Promise<NginxApplyState> {
    if (mode === 'off') return { pending: true, lastCheck: null };
    const test = await run(['-t']);
    if (!test.ok || mode === 'test') {
        return { pending: true, lastCheck: { ok: test.ok, output: test.output, at, reloaded: false } };
    }
    const reload = await run(['-s', 'reload']);
    return {
        pending: !reload.ok,
        lastCheck: { ok: reload.ok, output: reload.ok ? test.output : reload.output, at, reloaded: reload.ok },
    };
}

/** Tests and reloads nginx as the setting says. Never throws: the result is in the returned state. */
export async function applyNginxChangesAsync(options: ApplyOptions = {}): Promise<NginxApplyState> {
    const dataRoot = options.dataRoot ?? DATA_ROOT;
    const mode: NginxApplyMode = options.force ? 'reload' : (await readSettingsAsync(dataRoot)).nginxApply;
    const at = (options.now ?? new Date()).toISOString();
    const state = await checkAsync(mode, options.run ?? runNginx, at);
    return writeStateAsync(dataRoot, state);
}

/** Hides a failed check; a change that is still not live stays flagged. */
export async function dismissNginxCheckAsync(dataRoot: string = DATA_ROOT): Promise<NginxApplyState> {
    const state = await readNginxApplyStateAsync(dataRoot);
    return writeStateAsync(dataRoot, { ...state, lastCheck: null });
}
