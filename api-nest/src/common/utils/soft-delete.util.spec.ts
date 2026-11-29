import { buildLiberatedEmail } from './soft-delete.util.js';

describe('buildLiberatedEmail', () => {
  it('appends .delete.<epoch_ms> within 255 characters', () => {
    const liberated = buildLiberatedEmail('user@example.com', 1764244800000);
    expect(liberated).toBe('user@example.com.delete.1764244800000');
    expect(liberated.length).toBeLessThanOrEqual(255);
  });

  it('truncates long prefixes to stay within 255 characters', () => {
    const longEmail = `${'a'.repeat(245)}@example.com`;
    const liberated = buildLiberatedEmail(longEmail, 1764244800000);
    expect(liberated.length).toBe(255);
    expect(liberated.endsWith('.delete.1764244800000')).toBe(true);
  });
});
