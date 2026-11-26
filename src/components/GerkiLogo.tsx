import React from 'react';

interface GerkiLogoProps {
  compact?: boolean;
  className?: string;
}

export const GerkiLogo: React.FC<GerkiLogoProps> = ({ compact = false, className = '' }) => {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width="34"
        height="34"
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        {/* Terraced farm crest in deep forest green */}
        <rect x="2" y="2" width="36" height="36" rx="10" fill="#1B4332" />
        {/* Harvest dawn sun in warm terracotta */}
        <circle cx="27" cy="13" r="4.5" fill="#C85A32" />
        {/* Twin botanical sprout leaves */}
        <path
          d="M19.5 23.5C19.5 16.8 14.8 12.2 9.5 12.2C9.5 18.6 13.4 23.5 19.5 23.5Z"
          fill="#FAF7F2"
        />
        <path
          d="M20.5 23.5C20.5 18.2 24.4 14.5 29 14.5C29 19.8 25.4 23.5 20.5 23.5Z"
          fill="#95D5B2"
        />
        {/* Furrowed farm terraces */}
        <path
          d="M8.5 27.5C13.5 25.5 26.5 25.5 31.5 27.5"
          stroke="#FAF7F2"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M11 32C15.5 30.4 24.5 30.4 29 32"
          stroke="#C85A32"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      {!compact && (
        <span className="font-display text-xl font-bold tracking-tight text-[#1F2421]">
          Gerki<span className="text-[#1B4332]">Farms</span>
        </span>
      )}
    </span>
  );
};
