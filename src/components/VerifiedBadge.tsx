interface VerifiedBadgeProps {
  className?: string;
  title?: string;
}

export function VerifiedBadge({ className = 'w-4 h-4', title = 'Verified on Banglabook' }: VerifiedBadgeProps) {
  return (
    <span className="inline-flex items-center align-middle shrink-0" title={title} aria-label={title}>
      <svg viewBox="0 0 24 24" className={`${className} text-[#0866FF]`} fill="currentColor" aria-hidden="true">
        <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1.45 14.2l-3.7-3.7 1.41-1.41 2.29 2.29 5.3-5.3 1.41 1.41-6.71 6.71z" />
      </svg>
    </span>
  );
}
