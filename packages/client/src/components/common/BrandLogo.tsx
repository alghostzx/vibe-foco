import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md', className = '' }) => {
  const sizeClass =
    size === 'sm'
      ? 'h-12 max-w-[220px]'
      : size === 'lg'
        ? 'h-32 sm:h-44 max-w-[540px]'
        : 'h-20 sm:h-24 max-w-[340px]';

  return (
    <div
      className={`relative inline-flex items-center justify-center overflow-hidden rounded-2xl ${className}`}
    >
      <img
        src="/brand/logo.jpg"
        alt="Vibe-Foco"
        className={`${sizeClass} w-auto object-cover rounded-2xl shadow-xl border border-white/10`}
        draggable={false}
      />
    </div>
  );
};

interface SheriffBadgeProps {
  className?: string;
  label?: string;
}

/**
 * Distinct Sheriff Star / Judge authority badge (explicitly NO crown per PROJECT.md).
 */
export const SheriffBadge: React.FC<SheriffBadgeProps> = ({
  className = 'w-5 h-5',
  label = 'Anfitrião (Juiz da Sala)',
}) => (
  <span
    className="inline-flex items-center gap-1"
    title={label}
    aria-label={label}
    data-testid="sheriff-badge"
  >
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M16 2.5L19.4 9.8L27.4 9.5L22.5 16L27.4 22.5L19.4 22.2L16 29.5L12.6 22.2L4.6 22.5L9.5 16L4.6 9.5L12.6 9.8L16 2.5Z"
        fill="#FACC15"
        stroke="#78350F"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="4.5" fill="#FEF08A" stroke="#78350F" strokeWidth="1.6" />
      <circle cx="16" cy="2.5" r="2" fill="#FDE047" stroke="#78350F" strokeWidth="1.2" />
      <circle cx="27.4" cy="9.5" r="2" fill="#FDE047" stroke="#78350F" strokeWidth="1.2" />
      <circle cx="27.4" cy="22.5" r="2" fill="#FDE047" stroke="#78350F" strokeWidth="1.2" />
      <circle cx="16" cy="29.5" r="2" fill="#FDE047" stroke="#78350F" strokeWidth="1.2" />
      <circle cx="4.6" cy="22.5" r="2" fill="#FDE047" stroke="#78350F" strokeWidth="1.2" />
      <circle cx="4.6" cy="9.5" r="2" fill="#FDE047" stroke="#78350F" strokeWidth="1.2" />
    </svg>
  </span>
);
