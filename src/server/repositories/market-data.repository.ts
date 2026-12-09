import { randomUUID } from 'node:crypto';
import { resolveDb, type DbExecutor } from './db-executor';
import { marketDataCache } from '@/server/db/schema';
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { validSeriesValues } from '@/lib/types/market-data.types';
import type { MarketDataCacheRow, TimeSeriesEntry } from '@/lib/types/market-data.types';

const quoteColumns = {
  symbol: marketDataCache.symbol,
  data: marketDataCache.data,
  last_updated: marketDataCache.last_updated,
  last_checked_at: marketDataCache.last_checked_at,
};

function project(
  row: Pick<typeof marketDataCache.$inferSelect, keyof typeof quoteColumns>
): MarketDataCacheRow {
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
    catalog_gap_count: 0,
    catalog_retry_at: null,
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
      .select(quoteColumns)
      .from(marketDataCache)
      .where(inArray(marketDataCache.symbol, normalized));
    return records.map(project);
  }

  static async listOptionalCatalogBatch(exclusions: string[], limit = 20): Promise<string[]> {
    const rows = await resolveDb()
      .select({ symbol: marketDataCache.symbol })
      .from(marketDataCache)
      .where(
        and(
          sql`case when jsonb_typeof(${marketDataCache.data}) = 'array'
          then jsonb_array_length(${marketDataCache.data}) > 0 else false end`,
          exclusions.length ? notInArray(marketDataCache.symbol, exclusions) : undefined,
          sql`(${marketDataCache.refresh_lease_until} is null or ${marketDataCache.refresh_lease_until} <= statement_timestamp())`,
          sql`(${marketDataCache.catalog_retry_at} is null or ${marketDataCache.catalog_retry_at} <= statement_timestamp())`
        )
      )
      .orderBy(
        sql`greatest(${marketDataCache.catalog_last_attempt_at}, ${marketDataCache.last_checked_at}) asc nulls first`,
        marketDataCache.symbol
      )
      .limit(limit);
    return rows.map(({ symbol }) => symbol);
  }

  /** Short database lease; the provider call does not hold a connection or lock. */
  static async tryClaimRefresh(
    symbol: string,
    minimumAgeMs: number,
    optionalCatalog = false
  ): Promise<string | null> {
    const token = randomUUID();
    const until = sql`clock_timestamp() + interval '30 seconds'`;
    const claimable = sql`(${marketDataCache.refresh_lease_until} is null or ${marketDataCache.refresh_lease_until} <= clock_timestamp())
      and (${marketDataCache.last_checked_at} is null or
        ${marketDataCache.last_checked_at} <= clock_timestamp() - (${minimumAgeMs} * interval '1 millisecond'))`;
    if (optionalCatalog) {
      // Only rotate rows actually claimed, never planned or provider-wide deferred rows.
      const [claimed] = await resolveDb()
        .update(marketDataCache)
        .set({
          refresh_lease_id: token,
          refresh_lease_until: until,
          catalog_last_attempt_at: sql`clock_timestamp()`,
        })
        .where(
          and(
            eq(marketDataCache.symbol, symbol.toUpperCase()),
            claimable,
            sql`(${marketDataCache.catalog_retry_at} is null or ${marketDataCache.catalog_retry_at} <= clock_timestamp())`
          )
        )
        .returning({ symbol: marketDataCache.symbol });
      return claimed ? token : null;
    }
    const [claimed] = await resolveDb()
      .insert(marketDataCache)
      .values({ symbol: symbol.toUpperCase(), refresh_lease_id: token, refresh_lease_until: until })
      .onConflictDoUpdate({
        target: marketDataCache.symbol,
        set: { refresh_lease_id: token, refresh_lease_until: until },
        setWhere: claimable,
      })
      .returning({ symbol: marketDataCache.symbol });
    return claimed ? token : null;
  }

  static async backoffCatalogGap(symbol: string, token: string): Promise<boolean> {
    const [row] = await resolveDb()
      .update(marketDataCache)
      .set({
        // Start at 24 hours, double on each consecutive gap, and cap at seven days.
        catalog_retry_at: sql`clock_timestamp() + least(7, power(2, ${marketDataCache.catalog_gap_count})) * interval '24 hours'`,
        catalog_gap_count: sql`least(5, ${marketDataCache.catalog_gap_count} + 1)`,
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
      .returning({ symbol: marketDataCache.symbol });
    return Boolean(row);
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
      .returning(quoteColumns);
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
