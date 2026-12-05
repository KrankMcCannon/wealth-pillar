import postgres from 'postgres';
import { performance } from 'node:perf_hooks';
import { moneyToMinorUnits } from '../../src/lib/utils/exact-money';

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://invalid/invalid');
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.pathname !== '/wealth_pillar_test'
  )
    throw new Error('The benchmark requires the isolated local wealth_pillar_test database');
  const db = postgres(url.toString(), { max: 1 });
  const samples = 100;
  const previous: number[] = [];
  const consistent: number[] = [];
  try {
    await db.unsafe(`
      CREATE TEMP TABLE bench_lots AS
        SELECT id, id::numeric(12,2) AS amount, 0.05::numeric(12,2) AS tax_paid
        FROM generate_series(1,250) AS id;
      CREATE TEMP TABLE bench_points AS
        SELECT d, (1000 + d)::numeric(12,2) AS value FROM generate_series(1,750) AS d;`);
    const old = async () => {
      await db`select * from bench_lots order by id`;
      const [totals] = await db`select sum(amount) as total, sum(tax_paid) as tax from bench_lots`;
      await db`select * from bench_points order by d`;
      return moneyToMinorUnits(totals!.total) + moneyToMinorUnits(totals!.tax);
    };
    const next = async () => {
      const rows = await db.begin('isolation level repeatable read read only', async (tx) => {
        const holdings = await tx`select * from bench_lots order by id`;
        await tx`select * from bench_points order by d`;
        return holdings;
      });
      return rows.reduce(
        (sum, row) => sum + moneyToMinorUnits(row.amount) + moneyToMinorUnits(row.tax_paid),
        BigInt(0)
      );
    };
    const timed = async (fn: () => Promise<bigint>, series: number[], save: boolean) => {
      const start = performance.now();
      const value = await fn();
      if (save) series.push(performance.now() - start);
      return value;
    };
    for (let i = 0; i < samples + 10; i++) {
      const save = i >= 10;
      let a: bigint;
      let b: bigint;
      if (i % 2) {
        a = await timed(old, previous, save);
        b = await timed(next, consistent, save);
      } else {
        b = await timed(next, consistent, save);
        a = await timed(old, previous, save);
      }
      if (a !== b) throw new Error('Portfolio totals disagree');
    }
    const percentiles = (values: number[]) => {
      values.sort((a, b) => a - b);
      return Object.fromEntries(
        [50, 95, 99].map((p) => [
          `p${p}Ms`,
          Number(values[Math.ceil((values.length * p) / 100) - 1]!.toFixed(2)),
        ])
      );
    };
    process.stdout.write(
      JSON.stringify(
        {
          scope:
            'DB read pattern, no HTTP/render/provider traffic; 250 synthetic lots / 750 snapshots',
          samples,
          previous: { dataQueries: 3, ...percentiles(previous) },
          consistent: { dataQueries: 2, transactionControl: 2, ...percentiles(consistent) },
        },
        null,
        2
      ) + '\n'
    );
  } finally {
    await db.end();
  }
}
main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
