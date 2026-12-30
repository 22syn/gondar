import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SCRIPT = path.resolve('scripts/artifact-crypt.mjs');
const KEY = 'a1'.repeat(32);
const OTHER = 'b2'.repeat(32);
const SECRET = '{"ticker":"FAKE","signal":"breakout"}';

let dir: string;
const at = (...p: string[]): string => path.join(dir, ...p);
const run = (args: string[], key?: string): SpawnSyncReturns<string> =>
    spawnSync(process.execPath, [SCRIPT, ...args], {
        encoding: 'utf8',
        env: key === undefined ? {} : { ARTIFACT_KEY: key },
    });

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crypt-'));
    fs.mkdirSync(at('src', 'inner'), { recursive: true });
    fs.writeFileSync(at('src', 'lean.json'), SECRET);
    fs.writeFileSync(at('src', 'inner', 'raw.bin'), Buffer.from([0, 255, 10, 13, 128]));
    fs.writeFileSync(at('src', '.hidden'), 'x');
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('artifact-crypt', () => {
    it('gives back the same bytes and leaves no encrypted copy', () => {
        expect(run(['encrypt', at('out'), at('src')], KEY).status).toBe(0);
        expect(run(['decrypt', at('out')], KEY).status).toBe(0);
        expect(fs.readFileSync(at('out', 'lean.json'), 'utf8')).toBe(SECRET);
        expect([...fs.readFileSync(at('out', 'inner', 'raw.bin'))]).toEqual([0, 255, 10, 13, 128]);
        expect(fs.readdirSync(at('out')).sort()).toEqual(['inner', 'lean.json']);
    });

    it('puts no readable content in the output folder or the log', () => {
        const r = run(['encrypt', at('out'), at('src')], KEY);
        expect(fs.readdirSync(at('out')).sort()).toEqual(['inner', 'lean.json.enc']);
        expect(fs.readFileSync(at('out', 'lean.json.enc')).includes('FAKE')).toBe(false);
        expect(r.stdout + r.stderr).toBe('encrypted 2 file(s)\n');
    });

    it.each([
        ['missing', undefined],
        ['empty', ''],
        ['too short', 'abcd'],
        ['not hex', 'z'.repeat(64)],
    ])('refuses to encrypt when the key is %s, and writes nothing', (_name, key) => {
        const r = run(['encrypt', at('out'), at('src')], key);
        expect(r.status).toBe(1);
        expect(r.stderr).toContain('ARTIFACT_KEY');
        expect(fs.existsSync(at('out'))).toBe(false);
    });

    it('fails on a wrong key and on a changed file', () => {
        run(['encrypt', at('out'), at('src', 'lean.json')], KEY);
        expect(run(['decrypt', at('out')], OTHER).status).toBe(1);
        expect(fs.existsSync(at('out', 'lean.json'))).toBe(false);
        const enc = at('out', 'lean.json.enc');
        const bytes = fs.readFileSync(enc);
        bytes[bytes.length - 1]! ^= 1;
        fs.writeFileSync(enc, bytes);
        expect(run(['decrypt', at('out')], KEY).status).toBe(1);
    });

    it('reads files of the old key while "new,old" is set', () => {
        run(['encrypt', at('out'), at('src', 'lean.json')], KEY);
        expect(run(['decrypt', at('out')], `${OTHER},${KEY}`).status).toBe(0);
        run(['encrypt', at('out2'), at('src', 'lean.json')], `${OTHER},${KEY}`);
        expect(run(['decrypt', at('out2')], OTHER).status).toBe(0);
    });

    it('leaves plain files from before the encryption alone, without a key', () => {
        expect(run(['decrypt', at('src')]).status).toBe(0);
        expect(fs.readFileSync(at('src', 'lean.json'), 'utf8')).toBe(SECRET);
    });

    it('fails when there is nothing to encrypt or the output folder is in use', () => {
        fs.mkdirSync(at('empty'));
        expect(run(['encrypt', at('out'), at('empty')], KEY).status).toBe(1);
        expect(run(['encrypt', at('src'), at('src', 'lean.json')], KEY).status).toBe(1);
    });
});
