import { open, type FileHandle } from 'node:fs/promises';

/** Reserve the exact output path before any quota-consuming work starts. */
export async function withPrivateMarketReport<T>(
  path: string,
  run: (report: FileHandle) => Promise<T>
): Promise<T> {
  const report = await open(path, 'wx', 0o600);
  try {
    return await run(report);
  } finally {
    // An interrupted report remains owner-only, and is never replaced on retry.
    await report.close();
  }
}
