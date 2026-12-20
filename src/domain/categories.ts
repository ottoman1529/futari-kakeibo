// 費目（大カテゴリー・小カテゴリー）の扱い

export interface CategoryGroup {
  id: string;
  name: string;
  sort: number;
  hidden: boolean;
  is_special: boolean;
  is_medical: boolean;
  is_system: boolean;
}

export interface Category {
  id: string;
  group_id: string;
  name: string;
  sort: number;
  hidden: boolean;
  is_system: boolean;
}

export interface CategoryIndex {
  groups: CategoryGroup[];
  categories: Category[];
  groupById: Map<string, CategoryGroup>;
  categoryById: Map<string, Category>;
  /** システム用の「その他/未分類」 */
  uncategorized: Category | null;
}

const bySort = <T extends { sort: number; name: string }>(a: T, b: T) => a.sort - b.sort || a.name.localeCompare(b.name, 'ja');

export function buildCategoryIndex(groups: CategoryGroup[], categories: Category[]): CategoryIndex {
  const sortedGroups = [...groups].sort(bySort);
  const sortedCats = [...categories].sort(bySort);
  return {
    groups: sortedGroups,
    categories: sortedCats,
    groupById: new Map(sortedGroups.map((g) => [g.id, g])),
    categoryById: new Map(sortedCats.map((c) => [c.id, c])),
    uncategorized: sortedCats.find((c) => c.is_system) ?? null,
  };
}

/** 「大カテゴリー/小カテゴリー」の文字列 */
export function categoryPath(index: CategoryIndex, categoryId: string | null | undefined): string {
  if (!categoryId) return '';
  const c = index.categoryById.get(categoryId);
  if (!c) return '';
  const g = index.groupById.get(c.group_id);
  return `${g?.name ?? ''}/${c.name}`;
}

/** プロンプトに埋め込む費目一覧（非表示のものは除く） */
export function visibleCategoryPaths(index: CategoryIndex): string[] {
  const out: string[] = [];
  for (const g of index.groups) {
    if (g.hidden) continue;
    for (const c of index.categories) {
      if (c.group_id !== g.id || c.hidden) continue;
      out.push(`${g.name}/${c.name}`);
    }
  }
  return out;
}

export type CategoryResolution =
  | { status: 'ok'; categoryId: string }
  /** 大カテゴリーだけが書かれていた（下書き画面で小カテゴリーを選ばせる） */
  | { status: 'groupOnly'; groupId: string }
  /** 費目一覧に無い（未分類にする） */
  | { status: 'unknown' }
  /** 書かれていない */
  | { status: 'none' };

const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

/**
 * AIが書いた「大/小」の文字列を、費目IDに対応づける。
 * 大と小が同じ名前の費目（例：食費/食費）も正しく扱う。
 * 非表示の費目も対応づける（一覧には出さないが、過去の名前で書かれた場合のため）。
 */
export function resolveCategory(index: CategoryIndex, raw: unknown): CategoryResolution {
  if (typeof raw !== 'string' || raw.trim() === '') return { status: 'none' };
  const parts = raw.split(/[/／]/).map((p) => p.trim()).filter((p) => p !== '');
  if (parts.length === 0) return { status: 'none' };

  const findGroup = (name: string) => index.groups.find((g) => norm(g.name) === norm(name));

  if (parts.length >= 2) {
    const group = findGroup(parts[0]!);
    const subName = parts.slice(1).join('/');
    if (group) {
      const cat = index.categories.find((c) => c.group_id === group.id && norm(c.name) === norm(subName));
      if (cat) return { status: 'ok', categoryId: cat.id };
      return { status: 'groupOnly', groupId: group.id };
    }
    return { status: 'unknown' };
  }

  // 1語だけ：大カテゴリー名なら大カテゴリーだけの指定として扱う
  const group = findGroup(parts[0]!);
  if (group) {
    return { status: 'groupOnly', groupId: group.id };
  }
  return { status: 'unknown' };
}
