import { describe, expect, it } from 'vitest';
import { parseCredentialsFile, testingbotCredentials } from '../../src/credentials.ts';

const noFile = () => undefined;

describe('testingbotCredentials', () => {
  it('reads TESTINGBOT_KEY and TESTINGBOT_SECRET, trimmed', () => {
    expect(testingbotCredentials({ TESTINGBOT_KEY: ' k ', TESTINGBOT_SECRET: 's' }, noFile)).toEqual({ key: 'k', secret: 's' });
  });

  it('falls back to TB_KEY and TB_SECRET', () => {
    expect(testingbotCredentials({ TB_KEY: 'k', TB_SECRET: 's' }, noFile)).toEqual({ key: 'k', secret: 's' });
  });

  it('falls back to ~/.testingbot only when neither variable is set', () => {
    expect(testingbotCredentials({}, () => 'fk:fs\n')).toEqual({ key: 'fk', secret: 'fs' });
    expect(() => testingbotCredentials({ TESTINGBOT_KEY: 'k' }, () => 'fk:fs')).toThrow(/^TESTINGBOT_SECRET is not set/);
  });

  it('names every missing variable', () => {
    expect(() => testingbotCredentials({ TESTINGBOT_KEY: '  ' }, noFile)).toThrow(/^TESTINGBOT_KEY and TESTINGBOT_SECRET are not set/);
  });

  it('parses key:secret files and ignores malformed ones', () => {
    expect(parseCredentialsFile('a:b')).toEqual({ key: 'a', secret: 'b' });
    expect(parseCredentialsFile('ab')).toBeUndefined();
    expect(parseCredentialsFile(':b')).toBeUndefined();
    expect(parseCredentialsFile('a:')).toBeUndefined();
    expect(parseCredentialsFile(undefined)).toBeUndefined();
  });
});
