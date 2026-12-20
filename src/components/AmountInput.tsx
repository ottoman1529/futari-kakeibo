import { useEffect, useState } from 'react';
import { parseAmount } from '../domain/money';

interface Props {
  value: number | null;
  onChange: (v: number | null) => void;
  id?: string;
  placeholder?: string;
}

/** 金額の入力（全角数字や「,」「円」も受け付ける） */
export function AmountInput({ value, onChange, id, placeholder = '金額' }: Props) {
  const [text, setText] = useState(value === null ? '' : String(value));
  useEffect(() => {
    // 外から値が変わったとき（一括変更など）だけ表示を合わせる
    if (parseAmount(text) !== value) setText(value === null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input
      id={id}
      inputMode="numeric"
      placeholder={placeholder}
      value={text}
      className={value === null ? 'needs-input amount' : 'amount'}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseAmount(e.target.value));
      }}
    />
  );
}
