/**
 * TestingBot credentials, read from the run's environment: `TESTINGBOT_KEY`
 * and `TESTINGBOT_SECRET`, or `TB_KEY` and `TB_SECRET`, the names
 * TestingBot's docs and its other tools use.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const TESTINGBOT_KEY = 'TESTINGBOT_KEY';
export const TESTINGBOT_SECRET = 'TESTINGBOT_SECRET';

export interface TestingBotCredentials {
  readonly key: string;
  readonly secret: string;
}

/**
 * The key and secret from `env`; else from `~/.testingbot` (`key:secret`, the file
 * `testingbot-tunnel` and TestingBot's CLI tools write). Throws naming what is
 * missing, never a value.
 */
export function testingbotCredentials(
  env: Readonly<Record<string, string | undefined>>,
  readCredentialsFile: () => string | undefined = defaultCredentialsFile,
): TestingBotCredentials {
  const key = envValue(env, TESTINGBOT_KEY) ?? envValue(env, 'TB_KEY');
  const secret = envValue(env, TESTINGBOT_SECRET) ?? envValue(env, 'TB_SECRET');
  if (key !== undefined && secret !== undefined) return { key, secret };
  if (key === undefined && secret === undefined) {
    const fromFile = parseCredentialsFile(readCredentialsFile());
    if (fromFile !== undefined) return fromFile;
  }
  const missing = [key === undefined ? TESTINGBOT_KEY : undefined, secret === undefined ? TESTINGBOT_SECRET : undefined].filter(
    (name): name is string => name !== undefined,
  );
  throw new Error(
    `${missing.join(' and ')} ${missing.length === 1 ? 'is' : 'are'} not set; set ${TESTINGBOT_KEY} and ${TESTINGBOT_SECRET} to your TestingBot key and secret (https://testingbot.com/members/user/edit) in the environment \`e2e run\` starts in`,
  );
}

/** `key:secret` on the file's first line, or `undefined` when the file is absent or reads otherwise. */
export function parseCredentialsFile(text: string | undefined): TestingBotCredentials | undefined {
  const line = text?.split(/\r?\n/, 1)[0]?.trim();
  if (line === undefined) return undefined;
  const separator = line.indexOf(':');
  if (separator <= 0 || separator === line.length - 1) return undefined;
  return { key: line.slice(0, separator).trim(), secret: line.slice(separator + 1).trim() };
}

function defaultCredentialsFile(): string | undefined {
  try {
    return readFileSync(join(homedir(), '.testingbot'), 'utf8');
  } catch {
    return undefined;
  }
}

/** A non-empty variable from the run's environment, trimmed, or `undefined`. */
function envValue(env: Readonly<Record<string, string | undefined>>, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? undefined : value;
}
