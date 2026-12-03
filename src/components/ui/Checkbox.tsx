import type { ChangeEvent, MouseEvent } from 'react';

interface CheckboxProps {
  checked: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  onClick?: (e: MouseEvent<HTMLLabelElement>) => void;
  indeterminate?: boolean;
  variant?: 'default' | 'header';
  uncheckedBgClassName?: string;
}

export default function Checkbox({
  checked,
  onChange,
  onClick,
  indeterminate = false,
  variant = 'default',
  uncheckedBgClassName,
}: CheckboxProps) {
  const isHeader = variant === 'header';

  const boxClass = indeterminate
    ? 'bg-primary/20 border-primary'
    : checked
      ? isHeader
        ? 'bg-white border-primary'
        : 'bg-primary border-primary'
      : (uncheckedBgClassName ?? 'bg-white border-gray-400 hover:border-gray-600');

  return (
    <label className="relative inline-flex cursor-pointer items-center" onClick={onClick}>
      <input type="checkbox" checked={checked} onChange={onChange} className="sr-only" />
      <div
        className={`flex h-4 w-4 items-center justify-center rounded border transition-all duration-150 ${boxClass}`}
      >
        {indeterminate && (
          <svg className="text-primary h-2.5 w-2.5" viewBox="0 0 12 12" fill="none">
            <path d="M2.5 6h7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        )}
        {!indeterminate && checked && (
          <svg
            className={`h-2.5 w-2.5 ${isHeader ? 'text-primary' : 'text-white'}`}
            viewBox="0 0 12 12"
            fill="none"
          >
            <path
              d="M2 6l3 3 5-5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </div>
    </label>
  );
}
