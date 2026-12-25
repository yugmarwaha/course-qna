import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '../lib/utils';

const LOOK = {
  primary: 'bg-ink text-paper hover:bg-ink/85',
  quiet: 'border border-line-strong text-ink hover:border-ink-3 hover:bg-ink/5',
  plain: 'text-ink-2 hover:bg-ink/5 hover:text-ink',
  danger: 'bg-bad text-paper hover:bg-bad/85',
};

const SIZE = {
  sm: 'h-8 gap-1.5 px-3 text-sm',
  md: 'h-10 gap-2 px-4 text-base',
  icon: 'h-9 w-9 justify-center',
};

export function buttonClass(look: keyof typeof LOOK = 'primary', size: keyof typeof SIZE = 'md') {
  return cn(
    'press inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-md font-medium disabled:cursor-not-allowed disabled:opacity-45',
    LOOK[look],
    SIZE[size]
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  look?: keyof typeof LOOK;
  size?: keyof typeof SIZE;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { look, size, className, type = 'button', ...props },
  ref
) {
  return <button ref={ref} type={type} className={cn(buttonClass(look, size), className)} {...props} />;
});

export default Button;
