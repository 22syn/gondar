#!/usr/bin/env node
/**
 * Encrypts the files a workflow uploads, because artifacts of a public
 * repository can be downloaded by anyone.
 *
 *   node scripts/artifact-crypt.mjs encrypt <out-dir> <file-or-dir>...
 *   node scripts/artifact-crypt.mjs decrypt <dir>
 *
 * encrypt: writes <name>.enc per file into <out-dir>. Folders keep their inner
 *          layout; dotfiles and symlinks are skipped.
 * decrypt: replaces every *.enc under <dir> with the original file. Files
 *          without the suffix are left alone, so artifacts from before the
 *          encryption still work.
 *
 * ARTIFACT_KEY: 64 hex characters (`openssl rand -hex 32`). To replace a key
 * use "new,old": the first encrypts, all of them are tried when decrypting.
 *
 * File: "GART1" | 12-byte IV | 16-byte tag | AES-256-GCM(gzip(data)).
 * Only counts are printed: the log is public too.
 * alpha-engine holds a copy of this file; change both.
 */
import { Buffer } from 'node:buffer';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { gunzipSync, gzipSync } from 'node:zlib';

const MAGIC = Buffer.from('GART1');
const HEADER = MAGIC.length + 12 + 16;

function readKeys() {
    const parts = (process.env.ARTIFACT_KEY ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (parts.length === 0) throw new Error('ARTIFACT_KEY is not set');
    if (!parts.every((p) => /^[0-9a-f]{64}$/i.test(p))) {
        throw new Error('ARTIFACT_KEY must be 64 hex characters (openssl rand -hex 32)');
    }
    return parts.map((p) => Buffer.from(p, 'hex'));
}

function seal(data, key) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(gzipSync(data)), cipher.final()]);
    return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
}

function open(blob, keys) {
    if (blob.length < HEADER || !blob.subarray(0, MAGIC.length).equals(MAGIC)) {
        throw new Error('not a file made by this script');
    }
    const iv = blob.subarray(MAGIC.length, MAGIC.length + 12);
    const tag = blob.subarray(MAGIC.length + 12, HEADER);
    for (const key of keys) {
        const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
        decipher.setAuthTag(tag);
        let packed;
        try {
            packed = Buffer.concat([decipher.update(blob.subarray(HEADER)), decipher.final()]);
        } catch {
            continue;
        }
        return gunzipSync(packed);
    }
    throw new Error('wrong ARTIFACT_KEY, or the file was changed');
}

function* walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) yield* walk(p);
        else if (entry.isFile()) yield p;
    }
}

function encrypt(outDir, sources) {
    const [key] = readKeys();
    const files = new Map();
    for (const src of sources) {
        const found = fs.statSync(src).isDirectory()
            ? [...walk(src)].map((f) => [path.relative(src, f), f])
            : [[path.basename(src), src]];
        for (const [name, file] of found) {
            if (files.has(name)) throw new Error('two source files have the same name');
            files.set(name, file);
        }
    }
    if (files.size === 0) throw new Error('nothing to encrypt');
    if (fs.existsSync(outDir) && fs.readdirSync(outDir).length > 0) {
        throw new Error('the output folder is not empty');
    }
    for (const [name, file] of files) {
        const out = path.join(outDir, `${name}.enc`);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, seal(fs.readFileSync(file), key));
    }
    process.stdout.write(`encrypted ${files.size} file(s)\n`);
}

function decrypt(dir) {
    const files = [...walk(dir)].filter((f) => f.endsWith('.enc'));
    const keys = files.length > 0 ? readKeys() : [];
    for (const file of files) {
        fs.writeFileSync(file.slice(0, -'.enc'.length), open(fs.readFileSync(file), keys));
        fs.rmSync(file);
    }
    process.stdout.write(`decrypted ${files.length} file(s)\n`);
}

const [command, target, ...sources] = process.argv.slice(2);
try {
    if (command === 'encrypt' && target && sources.length > 0) encrypt(target, sources);
    else if (command === 'decrypt' && target && sources.length === 0) decrypt(target);
    else throw new Error('usage: encrypt <out-dir> <file-or-dir>... | decrypt <dir>');
} catch (e) {
    process.stderr.write(`::error::artifact-crypt: ${e.message}\n`);
    process.exit(1);
}
