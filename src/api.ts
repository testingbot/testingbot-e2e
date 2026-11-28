/**
 * The parts of TestingBot's REST API (https://testingbot.com/support/api)
 * the providers use, over `fetch`: uploading an app to TestingBot Storage.
 * Every request is bounded, and errors never carry the key, the secret, or a
 * URL that may hold a signed token.
 */
import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';
import { ConfigurationError } from 'e2e/engine';
import type { TestingBotCredentials } from './credentials.ts';

export const DEFAULT_API_ENDPOINT = 'https://api.testingbot.com/v1';
const REQUEST_TIMEOUT_MS = 15_000;
/** An upload sends the whole build, which takes far longer than a JSON round trip. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

/**
 * The API at `TESTINGBOT_API_ENDPOINT` from the run's environment, else
 * TestingBot's own. Throws, without repeating the value, when the override is
 * not an http(s) URL or carries a username or password.
 */
export function testingbotApiEndpoint(env: Readonly<Record<string, string | undefined>>): string {
  const override = env['TESTINGBOT_API_ENDPOINT']?.trim();
  if (override === undefined || override === '') return DEFAULT_API_ENDPOINT;
  if (!URL.canParse(override) || !/^https?:$/.test(new URL(override).protocol)) {
    throw new ConfigurationError('INVALID_CONFIG', 'TESTINGBOT_API_ENDPOINT is not an http(s) URL');
  }
  const url = new URL(override);
  if (url.username !== '' || url.password !== '') {
    throw new ConfigurationError(
      'INVALID_CONFIG',
      'TESTINGBOT_API_ENDPOINT must not carry a username or password; set TESTINGBOT_KEY and TESTINGBOT_SECRET instead',
    );
  }
  return override.replace(/\/+$/, '');
}

/**
 * Uploads a local build to TestingBot Storage (`POST /storage`, multipart
 * field `file`) and resolves to its `tb://` app URL.
 */
export async function uploadApp(
  endpoint: string,
  credentials: TestingBotCredentials,
  file: string,
  signal: AbortSignal,
): Promise<string> {
  const form = new FormData();
  form.set('file', await openAsBlob(file), basename(file));
  const what = `TestingBot upload of ${basename(file)}`;
  const body = await requestJson(new URL(`${endpoint}/storage`), credentials, { method: 'POST', body: form }, signal, what, UPLOAD_TIMEOUT_MS);
  const appUrl = body['app_url'];
  if (typeof appUrl !== 'string' || !appUrl.startsWith('tb://')) throw new Error(`${what} failed: no tb:// app_url in the response`);
  return appUrl;
}

/** One authenticated request answered with a JSON object; anything else throws, as `what`, with the HTTP status and the API's message. */
export async function requestJson(
  url: URL,
  { key, secret }: TestingBotCredentials,
  init: { method: string; body?: FormData | URLSearchParams },
  signal: AbortSignal,
  what: string,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Record<string, unknown>> {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      ...init,
      headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`, Accept: 'application/json' },
      signal: AbortSignal.any([signal, timeout]),
    });
    text = await response.text();
  } catch (cause) {
    if (signal.aborted) throw new Error(`${what} cancelled`, { cause });
    if (timeout.aborted) throw new Error(`${what} got no answer within ${Math.round(timeoutMs / 1000)} s`, { cause });
    throw new Error(`${what} failed: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
  }
  let body: Record<string, unknown> | undefined;
  try {
    body = asRecord(JSON.parse(text));
  } catch {
    body = undefined;
  }
  if (!response.ok) {
    const message = body?.['error'] ?? body?.['message'];
    const detail = typeof message === 'string' && message !== '' ? ` (${message.slice(0, 200)})` : '';
    const hint = response.status === 401 ? '; check TESTINGBOT_KEY and TESTINGBOT_SECRET' : '';
    throw new Error(`${what} failed: HTTP ${response.status}${detail}${hint}`);
  }
  if (body === undefined) throw new Error(`${what} failed: HTTP ${response.status}, not JSON`);
  return body;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
}
