import React from 'react';

interface TspLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export const TspLogo: React.FC<TspLogoProps> = ({ size = 'md' }) => {
  const sizeClass =
    size === 'sm'
      ? 'h-9 w-9 rounded-xl text-xs'
      : size === 'xl'
        ? 'h-16 w-16 rounded-2xl text-xl'
        : size === 'lg'
          ? 'h-14 w-14 rounded-2xl text-base'
          : 'h-11 w-11 rounded-xl text-sm';

  return (
    <div
      className={`tsp-logo-mark inline-flex shrink-0 items-center justify-center font-extrabold tracking-tight text-white shadow-sm select-none ${sizeClass}`}
      aria-hidden="true"
    >
      TSP
    </div>
  );
};
