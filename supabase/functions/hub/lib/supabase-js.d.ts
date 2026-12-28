/** Minimal type surface used by the Deno-only PgStore.
 *
 * The real package is resolved by `functions/hub/deno.json` at deploy time;
 * it is intentionally not installed in the Node/vitest workspace. This ambient
 * declaration lets `tsc -p supabase/tsconfig.json` check the store without
 * pulling the package into the app bundle. It is not shipped to Deno.
 * Rows are schemaless here (the hub owns their validation), like PostgREST
 * without generated database types.
 */
declare module "@supabase/supabase-js" {
  export type SupabaseRow = Record<string, any>;

  export interface QueryError {
    message: string;
    code?: string;
  }

  export interface QueryResult<T> {
    data: T;
    error: QueryError | null;
  }

  export interface FilterBuilder<T> {
    eq(column: string, value: unknown): this;
    is(column: string, value: unknown): this;
    not(column: string, operator: string, value: unknown): this;
    neq(column: string, value: unknown): this;
    gt(column: string, value: unknown): this;
    or(filters: string): this;
    in(column: string, values: unknown[]): this;
    order(column: string, options?: { ascending?: boolean }): this;
    limit(count: number): this;
    range(from: number, to: number): this;
    maybeSingle(): Promise<QueryResult<T | null>>;
    single(): Promise<QueryResult<T>>;
    then<TResult1 = QueryResult<T[]>, TResult2 = never>(
      onfulfilled?: ((value: QueryResult<T[]>) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2>;
  }

  export interface MutationBuilder {
    eq(column: string, value: unknown): this;
    is(column: string, value: unknown): this;
    select(columns?: string): FilterBuilder<SupabaseRow>;
    then<TResult1 = QueryResult<SupabaseRow[]>, TResult2 = never>(
      onfulfilled?: ((value: QueryResult<SupabaseRow[]>) => TResult1 | PromiseLike<TResult1>) | null,
      onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
    ): Promise<TResult1 | TResult2>;
  }

  export interface StorageFileObject {
    name: string;
    metadata?: SupabaseRow | null;
  }

  export interface SupabaseClient {
    from(table: string): {
      select(columns?: string): FilterBuilder<SupabaseRow>;
      insert(row: SupabaseRow | SupabaseRow[]): Promise<QueryResult<null>>;
      upsert(row: SupabaseRow | SupabaseRow[], options?: { onConflict: string; ignoreDuplicates: boolean }): Promise<QueryResult<null>>;
      update(row: SupabaseRow): MutationBuilder;
      delete(): MutationBuilder;
    };
    rpc(name: "set_task_heart", args: Record<string, unknown>): Promise<QueryResult<boolean>>;
    rpc(
      name: string,
      args: Record<string, unknown>,
    ): Promise<QueryResult<SupabaseRow | SupabaseRow[] | null>>;
    storage: {
      from(bucket: string): {
        list(path: string, options?: { search?: string; limit?: number }): Promise<QueryResult<StorageFileObject[]>>;
        upload(path: string, bytes: ArrayBuffer, options?: { contentType?: string; upsert?: boolean }): Promise<QueryResult<unknown>>;
        download(path: string): Promise<QueryResult<Blob>>;
      };
    };
  }

  export function createClient(
    url: string,
    key: string,
    options?: Record<string, unknown>,
  ): SupabaseClient;
}
