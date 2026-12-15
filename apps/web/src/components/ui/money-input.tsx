'use client';
import { caretAfterDigits, formatAmountInput } from '@retail/shared/number';
import { type InputHTMLAttributes, useLayoutEffect, useRef, useState } from 'react';
import { Input } from './input';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue' | 'onChange' | 'type'> & {
  /** Удирдлагатай горим: утга, өөрчлөлтийг эцэг компонент хадгална. */
  value?: string;
  onValueChange?: (v: string) => void;
  /** Удирдлагагүй горим: эхний утга. */
  defaultValue?: string;
};

/**
 * Мөнгөн дүнгийн талбар: бичих явцад «56,000» гэж таслалтай харуулна.
 * Илгээх утга таслалтай мөр; сервер талд parseMoney таслалыг арилгаж цэвэр тоо болгоно.
 */
export function MoneyInput({ value, onValueChange, defaultValue, ...props }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const [inner, setInner] = useState(() => formatAmountInput(defaultValue ?? ''));
  const shown = value === undefined ? inner : formatAmountInput(value);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && caret.current !== null && document.activeElement === el) {
      el.setSelectionRange(caret.current, caret.current);
    }
    caret.current = null;
  });

  return (
    <Input
      {...props}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={shown}
      onChange={(e) => {
        const raw = e.target.value;
        const pos = e.target.selectionStart ?? raw.length;
        const before = raw.slice(0, pos).replace(/[^\d.]/g, '').length;
        const next = formatAmountInput(raw);
        caret.current = caretAfterDigits(next, before);
        if (value === undefined) setInner(next);
        onValueChange?.(next);
      }}
    />
  );
}
