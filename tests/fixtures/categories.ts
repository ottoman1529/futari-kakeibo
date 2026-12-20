// テスト用の架空の費目（初期の費目の一部）
import { buildCategoryIndex, type Category, type CategoryGroup } from '../../src/domain/categories';

const g = (id: string, name: string, sort: number, extra: Partial<CategoryGroup> = {}): CategoryGroup => ({
  id, name, sort, hidden: false, is_special: false, is_medical: false, is_system: false, ...extra,
});
const c = (id: string, group_id: string, name: string, sort: number, extra: Partial<Category> = {}): Category => ({
  id, group_id, name, sort, hidden: false, is_system: false, ...extra,
});

export const groups: CategoryGroup[] = [
  g('g-food', '食費', 10),
  g('g-daily', '日用品', 20),
  g('g-util', '水道・光熱費', 40),
  g('g-med', '健康・医療', 60, { is_medical: true }),
  g('g-special', '特別な支出', 110, { is_special: true }),
  g('g-other', 'その他', 120, { is_system: true }),
];

export const categories: Category[] = [
  c('c-grocery', 'g-food', '食料品', 10),
  c('c-eatout', 'g-food', '外食', 20),
  c('c-food', 'g-food', '食費', 70),
  c('c-daily', 'g-daily', '日用品', 10),
  c('c-elec', 'g-util', '電気代', 10),
  c('c-gas', 'g-util', 'ガス・灯油代', 20),
  c('c-water', 'g-util', '水道代', 30),
  c('c-hospital', 'g-med', '病院', 10),
  c('c-furniture', 'g-special', '家具・家電', 10),
  c('c-misc', 'g-other', '雑費', 10),
  c('c-uncat', 'g-other', '未分類', 20, { is_system: true }),
];

export const index = buildCategoryIndex(groups, categories);
