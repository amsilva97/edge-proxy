import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { NginxRunner, applyNginxChangesAsync, dismissNginxCheckAsync, readNginxApplyStateAsync } from './nginxApply';
import { NginxApplyMode, readSettingsAsync, writeSettingsAsync } from './settings';

let dataRoot: string;
const now = new Date('2026-12-02T10:00:00Z');
const passing = (): NginxRunner => vi.fn(async () => ({ ok: true, output: 'syntax is ok' }));
const failingTest: NginxRunner = vi.fn(async (args: string[]) => args[0] === '-t'
    ? { ok: false, output: 'unknown directive "foo"' }
    : { ok: true, output: '' });

async function setMode(mode: NginxApplyMode) {
    await writeSettingsAsync({ nginxApply: mode }, dataRoot);
}

beforeEach(async () => {
    dataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'edge-apply-'));
});

afterEach(async () => {
    await fs.rm(dataRoot, { recursive: true, force: true });
});

describe('settings', () => {
    test('default to test and reload, and ignore values they do not know', async () => {
        expect(await readSettingsAsync(dataRoot)).toEqual({ nginxApply: 'reload' });
        await fs.writeFile(path.join(dataRoot, 'settings.json'), '{"nginxApply":"sometimes"}');
        expect(await readSettingsAsync(dataRoot)).toEqual({ nginxApply: 'reload' });
        await fs.writeFile(path.join(dataRoot, 'settings.json'), 'not json');
        expect(await readSettingsAsync(dataRoot)).toEqual({ nginxApply: 'reload' });
    });
});

describe('applyNginxChangesAsync', () => {
    test('reload mode tests then reloads, and nothing is left pending', async () => {
        const run = passing();
        const state = await applyNginxChangesAsync({ dataRoot, run, now });
        expect(vi.mocked(run).mock.calls).toEqual([[['-t']], [['-s', 'reload']]]);
        expect(state).toEqual({ pending: false, lastCheck: { ok: true, output: 'syntax is ok', at: now.toISOString(), reloaded: true } });
        expect(await readNginxApplyStateAsync(dataRoot)).toEqual(state);
    });

    test('a failed test skips the reload and keeps the error', async () => {
        const state = await applyNginxChangesAsync({ dataRoot, run: failingTest, now });
        expect(vi.mocked(failingTest).mock.calls).toEqual([[['-t']]]);
        expect(state.pending).toBe(true);
        expect(state.lastCheck).toMatchObject({ ok: false, output: 'unknown directive "foo"', reloaded: false });
    });

    test('test mode only tests', async () => {
        await setMode('test');
        const run = passing();
        const state = await applyNginxChangesAsync({ dataRoot, run, now });
        expect(vi.mocked(run).mock.calls).toEqual([[['-t']]]);
        expect(state).toMatchObject({ pending: true, lastCheck: { ok: true, reloaded: false } });
    });

    test('off mode runs nothing and marks the change pending', async () => {
        await setMode('off');
        const run = passing();
        expect(await applyNginxChangesAsync({ dataRoot, run, now })).toEqual({ pending: true, lastCheck: null });
        expect(run).not.toHaveBeenCalled();
    });

    test('force tests and reloads whatever the setting says', async () => {
        await setMode('off');
        const run = passing();
        expect(await applyNginxChangesAsync({ dataRoot, run, now, force: true })).toMatchObject({ pending: false });
    });

    test('a failed reload stays pending with the reload error', async () => {
        const run: NginxRunner = async (args) => args[0] === '-t' ? { ok: true, output: 'ok' } : { ok: false, output: 'no pid' };
        expect(await applyNginxChangesAsync({ dataRoot, run, now })).toMatchObject({ pending: true, lastCheck: { ok: false, output: 'no pid' } });
    });
});

describe('dismissNginxCheckAsync', () => {
    test('hides the failure but keeps the change pending', async () => {
        await applyNginxChangesAsync({ dataRoot, run: failingTest, now });
        expect(await dismissNginxCheckAsync(dataRoot)).toEqual({ pending: true, lastCheck: null });
    });
});
