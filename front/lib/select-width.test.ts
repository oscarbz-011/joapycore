import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const select = readFileSync('components/ui/select.tsx', 'utf8');

describe('dropdown width', () => {
  it('opens exactly as wide as its field', () => {
    expect(select).toContain('w-(--anchor-width) origin');
    expect(select).not.toMatch(/anchor-width\) min-w-/);
  });

  it('keeps a fixed width on a field without one, instead of following the chosen text', () => {
    expect(select).toContain('"flex w-48 items-center');
    expect(select).not.toContain('w-fit items-center');
  });

  it('wraps long options instead of widening the list', () => {
    expect(select).not.toContain('whitespace-nowrap">');
  });

  it('no screen overrides the width of the open list', () => {
    const overrides = execSync('git grep -n "<SelectContent className=" -- app components || true', {
      encoding: 'utf8',
    }).trim();
    expect(overrides).toBe('');
  });
});
