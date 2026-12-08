/**
 * Access token for a Google service account, with no extra dependency.
 *
 * Lets the radar read a private Google Sheet, so the sheet does not need
 * "anyone with the link" sharing. Credentials come from
 * GOOGLE_SHEETS_CREDENTIALS_JSON (raw JSON, used in CI) or
 * GOOGLE_SHEETS_CREDENTIALS (path to the JSON file).
 */
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_READ_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const TOKEN_LIFETIME_SECONDS = 3600;

export interface ServiceAccount {
    readonly client_email: string;
    readonly private_key: string;
}

/** Returns undefined when no credentials are configured; throws when they are unusable. */
export function loadServiceAccount(): ServiceAccount | undefined {
    const inline = process.env.GOOGLE_SHEETS_CREDENTIALS_JSON?.trim();
    const path = process.env.GOOGLE_SHEETS_CREDENTIALS?.trim();
    if (!inline && !path) return undefined;

    let parsed: unknown;
    try {
        parsed = JSON.parse(inline || readFileSync(path as string, 'utf8'));
    } catch {
        // The parser's own message can quote the input, which is a private key.
        throw new Error('Google service-account credentials could not be read or parsed.');
    }
    const account = parsed as Partial<ServiceAccount> | null;
    if (!account?.client_email || !account.private_key) {
        throw new Error('Google service-account credentials lack client_email or private_key.');
    }
    return { client_email: account.client_email, private_key: account.private_key };
}

const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

export async function fetchDriveReadToken(account: ServiceAccount): Promise<string> {
    const issuedAt = Math.floor(Date.now() / 1000);
    const claims = {
        iss: account.client_email,
        scope: DRIVE_READ_SCOPE,
        aud: TOKEN_URL,
        iat: issuedAt,
        exp: issuedAt + TOKEN_LIFETIME_SECONDS,
    };
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url');

    const res = await fetch(TOKEN_URL, {
        method: 'POST',
        body: new URLSearchParams({
            grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
            assertion: `${unsigned}.${signature}`,
        }),
    });
    if (!res.ok) throw new Error(`Google token request failed: ${res.status} ${res.statusText}`);
    const { access_token: token } = (await res.json()) as { access_token?: string };
    if (!token) throw new Error('Google token response had no access_token.');
    return token;
}
