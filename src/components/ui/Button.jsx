const VARIANTS = {
  primary: 'bg-[#2563EB] text-white border border-[#2563EB] hover:bg-[#1D4ED8] hover:border-[#1D4ED8] disabled:opacity-50',
  secondary: 'secondary bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50',
  ghost: 'bg-transparent text-slate-600 border border-transparent hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50',
  danger: 'bg-red-600 text-white border border-red-600 hover:bg-red-700 hover:border-red-700 disabled:opacity-50',
  dangerOutline: 'bg-red-50 text-red-700 border border-red-200 hover:bg-red-100 disabled:opacity-50',
};

const SIZES = {
  sm: 'h-8 px-2.5 text-xs gap-1.5 rounded-[8px]',
  md: 'h-9 px-3.5 text-sm gap-2 rounded-[8px]',
  lg: 'h-10 px-4 text-sm gap-2 rounded-[8px]',
  icon: 'h-8 w-8 p-0 justify-center rounded-[8px]',
};

export default function Button({
  variant = 'secondary',
  size = 'md',
  type = 'button',
  className = '',
  children,
  ...props
}) {
  const variantClasses = VARIANTS[variant] || VARIANTS.secondary;
  const sizeClasses = SIZES[size] || SIZES.md;
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-medium transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap ${variantClasses} ${sizeClasses} ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}
