import { describe, expect, it } from 'vitest';
import { bookingDate, monthsToCreate } from '../../src/domain/recurring';
import { currentMonthTokyo } from '../../src/domain/dates';

describe('定期支出の作る月', () => {
  it('月末の扱い：その月に無い日は月末に寄せる', () => {
    expect(bookingDate('2025-02-01', 31)).toBe('2025-02-28');
    expect(bookingDate('2024-02-01', 30)).toBe('2024-02-29');
    expect(bookingDate('2025-04-01', 31)).toBe('2025-04-30');
    expect(bookingDate('2025-01-01', 31)).toBe('2025-01-31');
    expect(bookingDate('2025-01-01', 27)).toBe('2025-01-27');
  });

  it('終了月：終了月より後の月は作らない', () => {
    const def = { id: 'd', start_month: '2025-01-01', end_month: '2025-03-01' };
    expect(monthsToCreate(def, [], '2025-06-01')).toEqual(['2025-01-01', '2025-02-01', '2025-03-01']);
    // 開始月が今月より後なら何も作らない
    expect(monthsToCreate({ id: 'd', start_month: '2025-07-01', end_month: null }, [], '2025-06-01')).toEqual([]);
  });

  it('論理削除した月を作り直さない（既存の月は論理削除したものも含めて渡す）', () => {
    const def = { id: 'd', start_month: '2024-11-01', end_month: null };
    const existing = ['2024-11-01', '2024-12-01' /* 論理削除済み */, '2025-02-01'];
    expect(monthsToCreate(def, existing, '2025-03-01')).toEqual(['2025-01-01', '2025-03-01']);
  });

  it('今月の判定：Asia/Tokyo で月の境目を判断する', () => {
    // UTC では 1月31日 15:00 だが、東京では 2月1日 0:00
    expect(currentMonthTokyo(new Date('2025-01-31T15:00:00Z'))).toBe('2025-02-01');
    expect(currentMonthTokyo(new Date('2025-01-31T14:59:59Z'))).toBe('2025-01-01');
    const def = { id: 'd', start_month: '2025-01-01', end_month: null };
    expect(monthsToCreate(def, ['2025-01-01'], currentMonthTokyo(new Date('2025-01-31T15:00:00Z')))).toEqual(['2025-02-01']);
    // 年をまたぐ
    expect(monthsToCreate({ id: 'd', start_month: '2024-12-01', end_month: null }, [], '2025-01-01')).toEqual([
      '2024-12-01',
      '2025-01-01',
    ]);
  });
});
