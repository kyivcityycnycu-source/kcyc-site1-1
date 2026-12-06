import type { SiteSettings } from '../types';

/** Hardcoded fallbacks — used until Firestore `settings/site` is filled. */
export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  contacts: {
    addressUk: 'м. Київ, вул. Хрещатик, 36',
    addressEn: 'Kyiv, Khreshchatyk St, 36',
    addressMapsUrl: 'https://maps.app.goo.gl/oLVazPLxvkL6ibrv6',
    email: 'kyiv.city.yc.nycu@gmail.com',
    phoneDisplay: '+38 (099) 456-87-64',
    phoneTel: '+380994568764',
  },
  social: {
    instagram: 'https://www.instagram.com/kyiv.city.yc.nycu/',
    facebook: 'https://www.facebook.com/kyiv.city.yc.nycu/',
    telegram: 'https://t.me/Kyiv_City_Youth_Council',
    linkedin:
      'https://www.linkedin.com/company/kyiv-city-youth-council?originalSubdomain=ua',
    youtube: 'https://www.youtube.com/@kyiv_city_youth_council',
    nycUkraine: 'https://nycukraine.org',
  },
  links: {
    memorandum:
      'https://docs.google.com/document/d/1zi_9RikvGg2VJk5JsNUi4LAozJq3gk1e/edit?usp=sharing&ouid=108583037115454714008&rtpof=true&sd=true',
    chronologyDoc:
      'https://drive.google.com/file/d/1JB4xZ5lr2SSmZ6geFVh2NTWFFzSwhA6-/view',
    participantJoinForm:
      'https://docs.google.com/forms/d/e/1FAIpQLSfDE3b0ssxN7aS-wJdNhOeUXP8b1wovn3rDUujiN4tx7Tb9ww/viewform',
  },
  stats: {
    projects: 100,
    organizations: 12,
    partners: 20,
    initiatives: 100,
    suffix: '+',
  },
};

export function mergeSiteSettings(
  partial?: Partial<SiteSettings> | null
): SiteSettings {
  const p = partial || {};
  return {
    contacts: { ...DEFAULT_SITE_SETTINGS.contacts, ...(p.contacts || {}) },
    social: { ...DEFAULT_SITE_SETTINGS.social, ...(p.social || {}) },
    links: { ...DEFAULT_SITE_SETTINGS.links, ...(p.links || {}) },
    stats: { ...DEFAULT_SITE_SETTINGS.stats, ...(p.stats || {}) },
  };
}

export function gmailComposeUrl(email: string): string {
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(email)}`;
}

export function mailtoUrl(email: string): string {
  return `mailto:${email}`;
}
