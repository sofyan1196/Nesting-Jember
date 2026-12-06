import React from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP: Record<NonNullable<BrandLogoProps['size']>, string> = {
  sm: 'w-7 h-7',
  md: 'w-10 h-10',
  lg: 'w-14 h-14',
  xl: 'w-20 h-20',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'sm', className = '' }) => {
  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Logo monogram SN SofNest Studio"
      className={`${SIZE_MAP[size]} shrink-0 select-none ${className}`}
    >
      {/* Dark industrial backing plate */}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="12"
        fill="#141518"
        stroke="#34373D"
        strokeWidth="2"
      />
      {/* Subtle cyan registration corner accent */}
      <path
        d="M12 6H52C55.3137 6 58 8.68629 58 12V16"
        stroke="#0EA5E9"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeOpacity="0.65"
      />
      <path
        d="M52 58H12C8.68629 58 6 55.3137 6 52V48"
        stroke="#0EA5E9"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeOpacity="0.35"
      />

      {/* Precision geometric S */}
      <path
        d="M28.5 22.5H19.5C17.0147 22.5 15 24.5147 15 27C15 29.4853 17.0147 31.5 19.5 31.5H24.5C26.9853 31.5 29 33.5147 29 36C29 38.4853 26.9853 40.5 24.5 40.5H15"
        stroke="#F1F5F9"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Precision geometric N with cyan bridge */}
      <path
        d="M35.5 40.5V22.5L49 40.5V22.5"
        stroke="#38BDF8"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Pre-press registration dot */}
      <circle cx="49" cy="14.5" r="2" fill="#0EA5E9" />
    </svg>
  );
};
