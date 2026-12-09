import { lstat, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { withPrivateMarketReport } from './private-report';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wealth-market-report-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

it('reserves an exclusive owner-only file before running and closes the handle', async () => {
  const path = join(dir, 'report.json');
  const fd = await withPrivateMarketReport(path, async (report) => {
    expect((await lstat(path)).mode & 0o777).toBe(0o600);
    await report.writeFile('{"ok":true}');
    return report;
  });
  expect(fd.fd).toBe(-1);
  expect(await readFile(path, 'utf8')).toBe('{"ok":true}');
});

it('never runs on an existing path, a symlink, or a missing directory', async () => {
  const path = join(dir, 'existing');
  const link = join(dir, 'link');
  await writeFile(path, 'untouched');
  await symlink(path, link);
  const work = vi.fn();
  for (const badPath of [path, link, join(dir, 'absent', 'report')]) {
    await expect(withPrivateMarketReport(badPath, work)).rejects.toThrow();
  }
  expect(work).not.toHaveBeenCalled();
  expect(await readFile(path, 'utf8')).toBe('untouched');
});

it('closes on failure and keeps the reserved output private', async () => {
  const path = join(dir, 'interrupted');
  const failure = new Error('test interruption');
  let captured: { fd: number } | undefined;
  await expect(
    withPrivateMarketReport(path, async (report) => {
      captured = report;
      throw failure;
    })
  ).rejects.toBe(failure);
  expect(captured?.fd).toBe(-1);
  expect((await lstat(path)).mode & 0o777).toBe(0o600);
  expect(await readFile(path, 'utf8')).toBe('');
});
