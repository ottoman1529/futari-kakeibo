import { supabase } from '../lib/supabase';
import type { Category, CategoryGroup } from '../domain/categories';

const GROUP_COLS = 'id, name, sort, hidden, is_special, is_medical, is_system';
const CAT_COLS = 'id, group_id, name, sort, hidden, is_system';

export async function loadCategories(): Promise<{ groups: CategoryGroup[]; categories: Category[] }> {
  const [g, c] = await Promise.all([
    supabase.from('category_groups').select(GROUP_COLS).order('sort'),
    supabase.from('categories').select(CAT_COLS).order('sort'),
  ]);
  if (g.error) throw g.error;
  if (c.error) throw c.error;
  return { groups: g.data, categories: c.data };
}

export async function addGroup(householdId: string, name: string, sort: number): Promise<void> {
  const { error } = await supabase.from('category_groups').insert({ household_id: householdId, name, sort });
  if (error) throw error;
}

export async function updateGroup(
  id: string,
  patch: Partial<Pick<CategoryGroup, 'name' | 'hidden' | 'is_special' | 'is_medical'>>,
): Promise<void> {
  const { error } = await supabase.from('category_groups').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteGroup(id: string): Promise<void> {
  const { error } = await supabase.from('category_groups').delete().eq('id', id);
  if (error) throw error;
}

export async function addCategory(householdId: string, groupId: string, name: string, sort: number): Promise<void> {
  const { error } = await supabase.from('categories').insert({ household_id: householdId, group_id: groupId, name, sort });
  if (error) throw error;
}

export async function updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'hidden'>>): Promise<void> {
  const { error } = await supabase.from('categories').update(patch).eq('id', id);
  if (error) throw error;
}

export async function deleteCategory(id: string): Promise<void> {
  const { error } = await supabase.from('categories').delete().eq('id', id);
  if (error) throw error;
}
