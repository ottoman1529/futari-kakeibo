// Supabase（PostgREST）の1回の取得件数の上限を超えても、全件を読み込むための補助

const PAGE = 1000;

/**
 * ページを分けて全件を読む。
 * @param page from〜to の範囲を読む関数（.range(from, to) を付けたクエリを返す）
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** Supabaseのエラーを、画面に出せる文字列にする */
export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') {
    return (e as { message: string }).message;
  }
  return String(e);
}
