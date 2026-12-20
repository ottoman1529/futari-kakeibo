import { describe, expect, it } from 'vitest';
import { formatCell, toCsv } from '../../src/domain/csv';
import { backupToCsv, buildMyBackup, CSV_HEADER } from '../../src/domain/exportData';
import { categories, groups } from '../fixtures/categories';

describe('CSVの無害化', () => {
  it('= + - @ タブ 改行 で始まる文字列に「\'」を付け、金額は数値のまま出す。BOM付きでExcelで文字化けしない', () => {
    expect(formatCell('=HYPERLINK("http://example.com")')).toBe(`"'=HYPERLINK(""http://example.com"")"`);
    expect(formatCell('+1')).toBe("'+1");
    expect(formatCell('-2')).toBe("'-2");
    expect(formatCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(formatCell('\tタブ')).toBe("'\tタブ");
    expect(formatCell('\n改行')).toBe(`"'\n改行"`);
    expect(formatCell('普通の品名')).toBe('普通の品名');
    expect(formatCell('カンマ,あり')).toBe('"カンマ,あり"');
    expect(formatCell(-500)).toBe('-500');
    expect(formatCell(null)).toBe('');

    const csv = toCsv(['a', 'b'], [['=1+1', -300]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toBe("\uFEFFa,b\r\n'=1+1,-300\r\n");

    // 書き出し全体：品目1行ずつ、論理削除した明細は除く
    const backup = buildMyBackup({
      exportedAt: '2025-04-01T00:00:00Z',
      year: 2025,
      household: { id: 'h', ratio_pct: 60 },
      members: [{ id: 'a', display_name: '太郎' }, { id: 'b', display_name: '花子' }],
      categoryGroups: groups.map((g) => ({ ...g, household_id: 'h' })),
      categories: categories.map((c) => ({ ...c, household_id: 'h' })),
      recurringExpenses: [],
      receipts: [
        {
          id: 'r1', household_id: 'h', kind: 'receipt', store: '架空マート', date: '2025-03-04', paid_by: 'a',
          source: 'ai', deleted_at: null,
          items: [
            { id: 'i1', receipt_id: 'r1', household_id: 'h', name: '=cmd|calc', amount: 300, category_id: 'c-grocery', scope: 'shared', owner_member_id: null, patient_member_id: null, patient_name: null, provider_name: null, sort: 0 },
            { id: 'i2', receipt_id: 'r1', household_id: 'h', name: '湿布', amount: 500, category_id: 'c-hospital', scope: 'private', owner_member_id: 'b', patient_member_id: 'b', patient_name: null, provider_name: '架空薬局', sort: 1 },
          ],
        },
        { id: 'r2', household_id: 'h', kind: 'receipt', store: '家賃', date: '2025-03-27', paid_by: 'a', source: 'recurring', deleted_at: '2025-03-28T00:00:00Z', items: [
          { id: 'i3', name: '家賃', amount: 80000, category_id: 'c-misc', scope: 'shared', owner_member_id: null, patient_member_id: null, patient_name: null, provider_name: null, sort: 0 },
        ] },
        { id: 'r3', household_id: 'h', kind: 'bill', store: '架空電力', date: '2024-12-25', paid_by: 'b', source: 'ai', deleted_at: null, items: [] },
      ],
      settlements: [],
    });
    expect(backup.schema).toBe('kakeibo-backup/v1');
    expect(backup.receipts.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(backup.receipts[0]!.items[0]).not.toHaveProperty('household_id');
    const lines = backupToCsv(backup).replace('\uFEFF', '').trimEnd().split('\r\n');
    expect(lines[0]).toBe(CSV_HEADER.join(','));
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe("2025-03-04,レシート,架空マート,'=cmd|calc,300,食費,食料品,共有,,太郎,,,");
    expect(lines[2]).toBe('2025-03-04,レシート,架空マート,湿布,500,健康・医療,病院,個人,花子,太郎,,花子,架空薬局');
  });
});
