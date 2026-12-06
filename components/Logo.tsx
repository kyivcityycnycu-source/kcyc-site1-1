import React, { useEffect } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';

interface LogoProps {
  className?: string;
  forceTheme?: 'light' | 'dark';
}

/** Same PNG assets as Storage — served from the site for faster first paint */
export const LOGOS = {
  uk: {
    light: '/logos/logo-uk-light.png',
    dark: '/logos/logo-uk-dark.png',
  },
  en: {
    light: '/logos/logo-en-light.png',
    dark: '/logos/logo-en-dark.png',
  },
} as const;

const ALL_LOGO_URLS = [
  LOGOS.uk.light,
  LOGOS.uk.dark,
  LOGOS.en.light,
  LOGOS.en.dark,
];

let logosPrefetched = false;

function prefetchAllLogos() {
  if (logosPrefetched || typeof document === 'undefined') return;
  logosPrefetched = true;
  ALL_LOGO_URLS.forEach((href) => {
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.as = 'image';
    link.href = href;
    document.head.appendChild(link);
  });
}

export const Logo: React.FC<LogoProps> = ({ className = 'h-12', forceTheme }) => {
  const { language } = useLanguage();
  const { theme } = useTheme();

  const activeTheme = forceTheme || theme;
  const langKey = language === 'en' ? 'en' : 'uk';
  const pair = LOGOS[langKey];
  const alt =
    language === 'uk' ? 'Київська Міська Молодіжна Рада' : 'Kyiv City Youth Council';

  useEffect(() => {
    prefetchAllLogos();
  }, []);

  // Keep both theme variants mounted so switching theme is instant (no re-fetch flash).
  return (
    <span className={`relative inline-flex items-center ${className}`}>
      <img
        src={pair.light}
        alt={activeTheme === 'light' ? alt : ''}
        aria-hidden={activeTheme !== 'light'}
        decoding="async"
        fetchPriority={activeTheme === 'light' ? 'high' : 'low'}
        className={`${className} w-auto object-contain transition-opacity duration-200 ${
          activeTheme === 'light' ? 'opacity-100 relative' : 'opacity-0 absolute inset-0 pointer-events-none'
        }`}
      />
      <img
        src={pair.dark}
        alt={activeTheme === 'dark' ? alt : ''}
        aria-hidden={activeTheme !== 'dark'}
        decoding="async"
        fetchPriority={activeTheme === 'dark' ? 'high' : 'low'}
        className={`${className} w-auto object-contain transition-opacity duration-200 ${
          activeTheme === 'dark' ? 'opacity-100 relative' : 'opacity-0 absolute inset-0 pointer-events-none'
        }`}
      />
    </span>
  );
};
