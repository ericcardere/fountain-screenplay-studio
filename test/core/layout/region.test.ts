import { describe, expect, it } from 'vitest';
import { paperOfRegion } from '../../../src/core';

describe('the paper of the region', () => {
  it('is US Letter in the United States and Canada', () => {
    expect(paperOfRegion('en-us', 'America/New_York')).toBe('letter');
    expect(paperOfRegion('es-US', 'America/Los_Angeles')).toBe('letter');
    expect(paperOfRegion('fr-ca', 'America/Toronto')).toBe('letter');
    expect(paperOfRegion('fr_CA', 'America/Montreal')).toBe('letter');
    expect(paperOfRegion('en-US', 'America/Indiana/Knox')).toBe('letter');
    expect(paperOfRegion('en-US', 'Pacific/Honolulu')).toBe('letter');
  });

  it('is A4 elsewhere', () => {
    expect(paperOfRegion('fr-be', 'Europe/Brussels')).toBe('a4');
    expect(paperOfRegion('en-gb', 'Europe/London')).toBe('a4');
    expect(paperOfRegion('pt-br', 'America/Sao_Paulo')).toBe('a4');
  });

  it('is A4 when the language and the time zone disagree: a computer in American English in Paris, a French writer in New York', () => {
    expect(paperOfRegion('en-us', 'Europe/Paris')).toBe('a4');
    expect(paperOfRegion('fr-fr', 'America/New_York')).toBe('a4');
  });

  it('follows the time zone when the language has no region, and is A4 when nothing is known', () => {
    expect(paperOfRegion('en', 'America/Chicago')).toBe('letter');
    expect(paperOfRegion('zh-hant-ca', 'America/Vancouver')).toBe('letter');
    expect(paperOfRegion(undefined, 'America/Chicago')).toBe('letter');
    expect(paperOfRegion(undefined, 'America/Mexico_City')).toBe('a4');
    expect(paperOfRegion('en-us', undefined)).toBe('a4');
    expect(paperOfRegion(undefined, undefined)).toBe('a4');
  });
});
