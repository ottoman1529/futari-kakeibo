import { createContext, useContext } from 'react';
import type { HouseholdInfo } from '../api/household';
import type { CategoryIndex } from '../domain/categories';

export interface AppContextValue extends HouseholdInfo {
  categories: CategoryIndex;
  /** 費目を読み直す */
  reloadCategories: () => Promise<void>;
  /** 世帯情報（比率など）を読み直す */
  reloadInfo: () => void;
  /** データが変わったら増える（一覧などの読み直しのきっかけ） */
  dataVersion: number;
  bumpData: () => void;
  /** メンバーの表示名 */
  memberName: (id: string | null | undefined) => string;
}

export const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(AppContext);
  if (!v) throw new Error('AppContext がありません');
  return v;
}
