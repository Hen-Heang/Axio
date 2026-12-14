/** Axio's original woven mark, shared by the workbench and public showcase. */
export function BrandMark({ className = 'size-6' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden focusable="false">
      <rect width="24" height="24" rx="6" className="fill-primary" />
      <g fill="none">
        <path d="M9 5v14M15 5v14M5 8h14M5 12h14M5 16h14" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="round" />
        <path d="M7.25 8h3.5" className="stroke-primary" strokeWidth="5" strokeLinecap="butt" />
        <path d="M6.5 8h5" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="butt" />
        <path d="M9 10.25v3.5" className="stroke-primary" strokeWidth="5" strokeLinecap="butt" />
        <path d="M9 9.5v5" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="butt" />
        <path d="M7.25 16h3.5" className="stroke-primary" strokeWidth="5" strokeLinecap="butt" />
        <path d="M6.5 16h5" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="butt" />
        <path d="M15 6.25v3.5" className="stroke-primary" strokeWidth="5" strokeLinecap="butt" />
        <path d="M15 5.5v5" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="butt" />
        <path d="M13.25 12h3.5" className="stroke-primary" strokeWidth="5" strokeLinecap="butt" />
        <path d="M12.5 12h5" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="butt" />
        <path d="M15 14.25v3.5" className="stroke-primary" strokeWidth="5" strokeLinecap="butt" />
        <path d="M15 13.5v5" className="stroke-primary-foreground" strokeWidth="2" strokeLinecap="butt" />
      </g>
    </svg>
  );
}
