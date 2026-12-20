import type { ReactNode } from 'react';

/** 画面全体に1つのメッセージを出す（読み込み中・オフライン・エラーなど） */
export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="center-page">
      <h1 className="center-title">{title}</h1>
      {children && <div className="center-body">{children}</div>}
    </main>
  );
}
