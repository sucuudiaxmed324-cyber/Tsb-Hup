import React from 'react';
import type { TspService } from '../lib/tsp-types';

export type BrandServiceKey = TspService | 'caawimo';

export interface ServiceThemeSpec {
  label: string;
  subtitle: string;
  badgeStyle: React.CSSProperties;
  accentColor: string;
  accentDarkClass: string;
  accentButtonStyle: React.CSSProperties;
  cardBorderClass: string;
  headerBorderClass: string;
  ambientGlowColor: string;
  underlineColor: string;
}

export const SERVICE_THEMES: Record<BrandServiceKey, ServiceThemeSpec> = {
  telesom: {
    label: 'TELESOM',
    subtitle: 'TELESOM Apps',
    badgeStyle: {
      background: 'linear-gradient(145deg, #0038D6 0%, #02329E 65%, #00219E 100%)',
      boxShadow: '0 6px 18px rgba(6, 60, 164, 0.28)',
    },
    accentColor: '#063CA4',
    accentDarkClass: 'text-[#063CA4] dark:text-[#12C9F3]',
    accentButtonStyle: {
      background: 'linear-gradient(135deg, #063CA4 0%, #0B5FE0 100%)',
      color: '#FFFFFF',
      boxShadow: '0 8px 20px rgba(6, 60, 164, 0.25)',
    },
    cardBorderClass: 'border-[#063CA4]/20 dark:border-[#12C9F3]/25',
    headerBorderClass: 'border-[#063CA4]/20 dark:border-[#12C9F3]/25',
    ambientGlowColor: 'rgba(6, 60, 164, 0.08)',
    underlineColor: '#FFD600',
  },
  somtel: {
    label: 'SOMTEL',
    subtitle: 'SOMTEL Apps',
    badgeStyle: {
      background: 'linear-gradient(145deg, #02329E 0%, #053DB8 70%, #0A2E8A 100%)',
      boxShadow: '0 6px 18px rgba(2, 50, 158, 0.28), inset 0 -2px 0 #FFE000',
    },
    accentColor: '#02329E',
    accentDarkClass: 'text-[#02329E] dark:text-[#FFE000]',
    accentButtonStyle: {
      background: 'linear-gradient(135deg, #02329E 0%, #0B47CC 100%)',
      color: '#FFFFFF',
      boxShadow: '0 8px 20px rgba(2, 50, 158, 0.28), inset 0 -2px 0 #FFE000',
    },
    cardBorderClass: 'border-[#EAB308]/45 dark:border-[#FFE000]/30',
    headerBorderClass: 'border-[#EAB308]/45 dark:border-[#FFE000]/30',
    ambientGlowColor: 'rgba(255, 224, 0, 0.09)',
    underlineColor: '#FFE000',
  },
  soltelco: {
    label: 'SOLTELCO',
    subtitle: 'SOLTELCO Apps',
    badgeStyle: {
      background:
        'radial-gradient(circle at 50% 24%, #A826FF 0%, #4C1D95 62%, #2E1065 100%)',
      boxShadow: '0 6px 18px rgba(109, 40, 217, 0.34), inset 0 -2px 0 #F0ABFC',
    },
    accentColor: '#6D28D9',
    accentDarkClass: 'text-[#6D28D9] dark:text-[#E879F9]',
    accentButtonStyle: {
      background: 'linear-gradient(135deg, #6D28D9 0%, #9333EA 100%)',
      color: '#FFFFFF',
      boxShadow: '0 8px 20px rgba(109, 40, 217, 0.30)',
    },
    cardBorderClass: 'border-purple-400/45 dark:border-fuchsia-400/35',
    headerBorderClass: 'border-purple-400/45 dark:border-fuchsia-400/35',
    ambientGlowColor: 'rgba(147, 51, 234, 0.10)',
    underlineColor: '#E879F9',
  },
  caawimo: {
    label: 'CAAWIMO',
    subtitle: 'CAAWIMO — Caawimaad',
    badgeStyle: {
      background: 'linear-gradient(145deg, #0038D6 0%, #02329E 68%, #00219E 100%)',
      boxShadow: '0 6px 18px rgba(0, 56, 214, 0.28)',
    },
    accentColor: '#0038D6',
    accentDarkClass: 'text-[#0038D6] dark:text-[#38BDF8]',
    accentButtonStyle: {
      background: 'linear-gradient(135deg, #0038D6 0%, #0284C7 100%)',
      color: '#FFFFFF',
      boxShadow: '0 8px 20px rgba(0, 56, 214, 0.25)',
    },
    cardBorderClass: 'border-sky-400/40 dark:border-sky-400/30',
    headerBorderClass: 'border-sky-400/40 dark:border-sky-400/30',
    ambientGlowColor: 'rgba(14, 165, 233, 0.08)',
    underlineColor: '#38BDF8',
  },
};

export const ServiceBrandIcon: React.FC<{
  service: BrandServiceKey;
  className?: string;
}> = ({ service, className = 'h-7 w-7' }) => {
  if (service === 'somtel') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <path
          d="M36 8 C35 20, 17 24, 16 38 C16 42, 18 46, 20 48 C20 38, 32 32, 38 22 C41 17, 40 11, 36 8 Z"
          fill="#FFE000"
        />
        <path
          d="M45 20 C44 30, 26 36, 24 49 C23 53, 24 55, 25 57 C30 50, 44 44, 48 33 C50 28, 49 23, 45 20 Z"
          fill="#FFD000"
        />
      </svg>
    );
  }

  if (service === 'soltelco') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <path
          d="M39 7 L19 35 H31 L25 57 L47 28 H34 L39 7 Z"
          fill="#FFFFFF"
          stroke="#FFFFFF"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <circle cx="44" cy="11" r="1.8" fill="#FFFFFF" opacity="0.9" />
        <circle cx="48" cy="16" r="1.4" fill="#FFFFFF" opacity="0.75" />
        <circle cx="41" cy="15" r="1.3" fill="#FFFFFF" opacity="0.8" />
      </svg>
    );
  }

  if (service === 'caawimo') {
    return (
      <svg viewBox="0 0 80 64" className={className} fill="none" aria-hidden="true">
        <path
          d="M10 16 C10 12.686 12.686 10 16 10 H30 L36 17 H60 C63.314 17 66 19.686 66 23 V31 C61.8 27.6 56.5 26 51 26 C38.3 26 28 36.3 28 49 C28 50.8 28.2 52.5 28.6 54 H16 C12.686 54 10 51.314 10 48 V16 Z"
          fill="#FFFFFF"
        />
        <circle cx="52" cy="44" r="14" stroke="#FFFFFF" strokeWidth="4.5" fill="none" />
        <path
          d="M52 36 V44 L58 47.5"
          stroke="#FFFFFF"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 110 80" className={className} fill="none" aria-hidden="true">
      <path d="M56 12 L88 68 L22 68 Z" fill="#FFD600" />
      <path d="M54 20 L69 49 L35 49 Z" fill="#063CA4" />
      <path
        d="M12 52 C8 28, 38 6, 74 12 C96 16, 102 36, 86 52 C70 68, 30 74, 12 52 Z"
        stroke="#0094FF"
        strokeWidth="7"
        strokeLinecap="round"
      />
      <path
        d="M28 58 C24 38, 48 18, 76 22 C94 24, 96 42, 82 54"
        stroke="#FFD600"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="48" cy="44" r="15" fill="#FFE000" />
    </svg>
  );
};

interface ServiceBrandBadgeProps {
  service: BrandServiceKey;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export const ServiceBrandBadge: React.FC<ServiceBrandBadgeProps> = ({
  service,
  size = 'md',
}) => {
  const theme = SERVICE_THEMES[service];
  const boxClass =
    size === 'sm'
      ? 'h-9 w-9 rounded-xl'
      : size === 'xl'
        ? 'h-16 w-16 rounded-2xl'
        : size === 'lg'
          ? 'h-14 w-14 rounded-2xl'
          : 'h-11 w-11 rounded-xl';

  const iconClass =
    size === 'sm'
      ? 'h-5 w-5'
      : size === 'xl'
        ? service === 'telesom'
          ? 'h-11 w-12'
          : 'h-10 w-10'
        : size === 'lg'
          ? service === 'telesom'
            ? 'h-9 w-10'
            : 'h-8 w-8'
          : service === 'telesom'
            ? 'h-7 w-8'
            : 'h-7 w-7';

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center border border-white/25 select-none ${boxClass}`}
      style={theme.badgeStyle}
      aria-hidden="true"
    >
      <ServiceBrandIcon service={service} className={iconClass} />
    </div>
  );
};
