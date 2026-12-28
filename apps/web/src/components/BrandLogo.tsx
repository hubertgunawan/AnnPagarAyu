interface BrandLogoProps {
  size?: 'sm' | 'lg';
  heading?: boolean;
}

export function BrandLogo({ size = 'lg', heading = false }: BrandLogoProps) {
  const wordmarkClass =
    size === 'lg'
      ? 'font-headline font-extrabold text-4xl tracking-tight text-inverse-surface leading-none'
      : 'font-headline font-extrabold text-2xl tracking-tight text-inverse-surface leading-none';
  const subtitleClass =
    size === 'lg'
      ? 'font-body font-medium text-xs tracking-[0.18em] text-on-surface-variant mt-1.5'
      : 'font-body font-medium text-[11px] tracking-[0.16em] text-on-surface-variant mt-1';
  const butterflyClass =
    size === 'lg'
      ? 'w-7 h-7 text-secondary ml-1.5 -mt-3 opacity-85'
      : 'w-5 h-5 text-secondary ml-1 -mt-2 opacity-85';

  return (
    <div className="inline-flex flex-col items-center">
      <div className="inline-flex items-center">
        {heading ? (
          <h1 className={wordmarkClass}>Ann</h1>
        ) : (
          <span className={wordmarkClass}>Ann</span>
        )}
        <svg
          aria-hidden="true"
          className={butterflyClass}
          fill="none"
          viewBox="0 0 32 32"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M16 14C14.5 9.5 9.5 6.5 5.5 8.5C2.5 10 3.5 15 7.5 16.5C5 18 4.5 22 7.5 23.5C10.5 25 14.5 21.5 16 17.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.25"
          />
          <path
            d="M16 14C17.5 9.5 22.5 6.5 26.5 8.5C29.5 10 28.5 15 24.5 16.5C27 18 27.5 22 24.5 23.5C21.5 25 17.5 21.5 16 17.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.25"
          />
          <path
            d="M16 11.5V21.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.25"
          />
          <path
            d="M16 11.5C15.2 9.8 14 8.8 13 8.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.1"
          />
          <path
            d="M16 11.5C16.8 9.8 18 8.8 19 8.5"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.1"
          />
        </svg>
      </div>
      <span className={subtitleClass}>Pagar ayu</span>
    </div>
  );
}
