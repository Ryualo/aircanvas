import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  tipSide?: 'right' | 'bottom' | 'top' | 'left';
  children: ReactNode;
}

export function IconButton({ label, active, tipSide = 'bottom', className = '', children, ...rest }: Props) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-tip={label}
      data-tip-side={tipSide}
      className={`icon-btn${active ? ' active' : ''} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}
