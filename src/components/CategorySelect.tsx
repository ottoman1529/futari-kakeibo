import { useApp } from '../lib/appContext';

interface Props {
  value: string | null;
  onChange: (categoryId: string) => void;
  /** 大カテゴリーだけが分かっているとき、その中から選ばせる */
  groupHintId?: string | null;
  id?: string;
}

/** 費目（小カテゴリー）を大カテゴリーごとに選ぶ。非表示の費目は、今選ばれている場合だけ出す */
export function CategorySelect({ value, onChange, groupHintId, id }: Props) {
  const { categories } = useApp();
  const groups = groupHintId
    ? categories.groups.filter((g) => g.id === groupHintId)
    : categories.groups;
  return (
    <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} className={value ? '' : 'needs-input'}>
      <option value="" disabled>
        {groupHintId ? `${categories.groupById.get(groupHintId)?.name ?? ''}の小カテゴリーを選ぶ` : '費目を選ぶ'}
      </option>
      {groups.map((g) => {
        const subs = categories.categories.filter((c) => c.group_id === g.id && (!c.hidden || c.id === value));
        if (subs.length === 0 || (g.hidden && !subs.some((c) => c.id === value))) return null;
        return (
          <optgroup key={g.id} label={g.name}>
            {subs.map((c) => (
              <option key={c.id} value={c.id}>
                {g.name}/{c.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}
