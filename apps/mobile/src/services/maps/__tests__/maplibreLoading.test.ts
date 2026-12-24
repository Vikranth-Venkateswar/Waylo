import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Every .ts/.tsx file under src. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('MapLibre loading', () => {
  it('never require()s the package (a second copy of it crashes the app)', () => {
    const offenders = sources(join(__dirname, '..', '..', '..')).filter((f) => /require\(\s*['"]@maplibre\/maplibre-react-native['"]/.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
