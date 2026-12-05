import { randomUUID } from 'node:crypto';
import { resolveDb, type DbExecutor } from './db-executor';
import { marketDataCache } from '@/server/db/schema';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { validSeriesValues } from '@/lib/types/market-data.types';
import type { MarketDataCacheRow, TimeSeriesEntry } from '@/lib/types/market-data.types';

function project(row: typeof marketDataCache.$inferSelect): MarketDataCacheRow {
  return {
    symbol: row.symbol,
    data: validSeriesValues(row.data),
    last_updated: row.last_updated.toISOString(),
    last_checked_at: row.last_checked_at?.toISOString() ?? null,
  };
}

function mergedSeries(incoming: ReturnType<typeof sql>) {
  return sql`(select coalesce(jsonb_agg(point order by point->>'datetime' desc), '[]'::jsonb)
    from (select distinct on (point->>'datetime') point
      from (select value as point, 0 as priority from jsonb_array_elements(
        case when jsonb_typeof(${marketDataCache.data}) = 'array' then ${marketDataCache.data} else '[]'::jsonb end)
        union all select value, 1 from jsonb_array_elements(${incoming})) points
      order by point->>'datetime', priority desc) unique_days)`;
}

function writeFields(incoming: ReturnType<typeof sql>) {
  const changed = sql`exists (
    select 1 from jsonb_array_elements(${incoming}) incoming
    where not exists (select 1 from jsonb_array_elements(
      case when jsonb_typeof(${marketDataCache.data}) = 'array' then ${marketDataCache.data} else '[]'::jsonb end
    ) previous where previous->>'datetime' = incoming->>'datetime'
      and previous->>'close' = incoming->>'close')
  )`;
  return {
    data: sql`case when ${changed} then ${mergedSeries(incoming)} else ${marketDataCache.data} end`,
    last_checked_at: sql`clock_timestamp()`,
    last_updated: sql`case when ${changed} then clock_timestamp() else ${marketDataCache.last_updated} end`,
  };
}

export class MarketDataRepository {
  static async findBySymbol(symbol: string): Promise<MarketDataCacheRow | null> {
    return (await this.findBySymbols([symbol]))[0] ?? null;
  }

  static async findBySymbols(
    symbols: string[],
    executor?: DbExecutor
  ): Promise<MarketDataCacheRow[]> {
    if (symbols.length === 0) return [];
    const normalized = Array.from(new Set(symbols.map((s) => s.toUpperCase())));
    const records = await resolveDb(executor)
      .select()
      .from(marketDataCache)
      .where(inArray(marketDataCache.symbol, normalized));
    return records.map(project);
  }

  /** Short database lease; the provider call does not hold a connection or lock. */
  static async tryClaimRefresh(symbol: string, minimumAgeMs: number): Promise<string | null> {
    const token = randomUUID();
    const until = sql`clock_timestamp() + interval '30 seconds'`;
    const [claimed] = await resolveDb()
      .insert(marketDataCache)
      .values({ symbol: symbol.toUpperCase(), refresh_lease_id: token, refresh_lease_until: until })
      .onConflictDoUpdate({
        target: marketDataCache.symbol,
        set: { refresh_lease_id: token, refresh_lease_until: until },
        setWhere: sql`(${marketDataCache.refresh_lease_until} is null or ${marketDataCache.refresh_lease_until} <= clock_timestamp())
          and (${marketDataCache.last_checked_at} is null or
            ${marketDataCache.last_checked_at} <= clock_timestamp() - (${minimumAgeMs} * interval '1 millisecond'))`,
      })
      .returning({ symbol: marketDataCache.symbol });
    return claimed ? token : null;
  }

  static async completeRefresh(symbol: string, token: string, data: TimeSeriesEntry[]) {
    const values = validSeriesValues(data);
    if (!values.length) throw new Error('No valid quotes');
    const [row] = await resolveDb()
      .update(marketDataCache)
      .set({
        ...writeFields(sql`${JSON.stringify(values)}::jsonb`),
        refresh_lease_id: null,
        refresh_lease_until: null,
      })
      .where(
        and(
          eq(marketDataCache.symbol, symbol.toUpperCase()),
          eq(marketDataCache.refresh_lease_id, token),
          sql`${marketDataCache.refresh_lease_until} > clock_timestamp()`
        )
      )
      .returning();
    return row ? project(row) : null;
  }

  static async upsert(symbol: string, data: TimeSeriesEntry[]) {
    const values = validSeriesValues(data);
    if (!values.length) throw new Error(`No valid quotes for ${symbol}`);
    await resolveDb()
      .insert(marketDataCache)
      .values({ symbol: symbol.toUpperCase(), data: values, last_checked_at: new Date() })
      .onConflictDoUpdate({ target: marketDataCache.symbol, set: writeFields(sql`excluded.data`) });
  }
}
