import { describe, expect, it } from 'vitest';
import { isTruncated } from './truncation';

describe('isTruncated', () => {
  it('is true when the text is wider than its box', () => {
    expect(isTruncated({ scrollWidth: 420, clientWidth: 300 })).toBe(true);
  });

  it('is false when the whole text fits', () => {
    expect(isTruncated({ scrollWidth: 300, clientWidth: 300 })).toBe(false);
  });

  it('is false before the element is mounted', () => {
    expect(isTruncated(null)).toBe(false);
  });
});
