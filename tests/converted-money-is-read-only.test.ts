import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry) ? [full] : [];
  });
}

const files = sourceFiles('src').map((path) => ({ path, source: readFileSync(path, 'utf8') }));
const converting = files.filter(({ source }) => /useDisplayCurrency/.test(source));

/**
 * A converted figure is for reading and never for recording.
 *
 * The settlement page can show its amounts in any of the trip's currencies,
 * converted through that currency's default rate. The trip is still settled
 * in its own currency, and every amount sent to the server is the
 * base-currency one.
 *
 * The two are easy to confuse in a file where both are in scope: swapping the
 * base currency for the displayed one in the call that records a transfer
 * type-checks, renders correctly, and writes ¥4,500 into a column that means
 * ฿4,500. Nothing else in the suite notices, because the mistake is in which
 * of two valid strings was passed. Hence a check on the source.
 */
describe('money on screen can be converted; money being written cannot', () => {
  it('finds the files that offer a currency toggle', () => {
    expect(converting.length).toBeGreaterThan(0);
  });

  it('never converts minor units with the currency being displayed', () => {
    const offenders: string[] = [];
    for (const { path, source } of converting) {
      for (const [index, line] of source.split('\n').entries()) {
        if (!/\b(from|to)MinorUnits\s*\(/.test(line)) continue;
        if (/display\.|displayCurrency|\bmoney\s*\(/.test(line)) {
          offenders.push(`${path}:${index + 1}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('never sends a displayed amount as the amount of a mutation', () => {
    const offenders: string[] = [];
    for (const { path, source } of converting) {
      for (const [index, line] of source.split('\n').entries()) {
        if (!/^\s*amount(Minor)?:/.test(line)) continue;
        if (/display\.|\bmoney\s*\(/.test(line)) offenders.push(`${path}:${index + 1}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('keeps the conversion itself out of anything that writes', () => {
    const serverFiles = files.filter(
      ({ source }) => /^['"]use server['"]/m.test(source) || /from ['"]server-only['"]/.test(source),
    );
    const offenders = serverFiles.filter(({ source }) => /convertFromBaseMinor/.test(source));
    expect(offenders.map((file) => file.path)).toEqual([]);
  });
});
