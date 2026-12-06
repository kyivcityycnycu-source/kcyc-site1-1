import React, { createContext, useContext, useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import type { SiteSettings } from '../types';
import {
  DEFAULT_SITE_SETTINGS,
  mergeSiteSettings,
} from '../lib/siteSettingsDefaults';

type SiteSettingsContextValue = {
  settings: SiteSettings;
  loading: boolean;
  saveSettings: (next: SiteSettings) => Promise<void>;
};

const SiteSettingsContext = createContext<SiteSettingsContextValue>({
  settings: DEFAULT_SITE_SETTINGS,
  loading: true,
  saveSettings: async () => undefined,
});

const SETTINGS_DOC = doc(db, 'settings', 'site');

export const SiteSettingsProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [settings, setSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsub = onSnapshot(
      SETTINGS_DOC,
      (snap) => {
        if (snap.exists()) {
          setSettings(mergeSiteSettings(snap.data() as Partial<SiteSettings>));
        } else {
          setSettings(DEFAULT_SITE_SETTINGS);
        }
        setLoading(false);
      },
      (err) => {
        console.warn('[SiteSettings]', err);
        setSettings(DEFAULT_SITE_SETTINGS);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const saveSettings = async (next: SiteSettings) => {
    const payload = mergeSiteSettings(next);
    await setDoc(SETTINGS_DOC, payload, { merge: true });
    setSettings(payload);
  };

  return (
    <SiteSettingsContext.Provider value={{ settings, loading, saveSettings }}>
      {children}
    </SiteSettingsContext.Provider>
  );
};

export const useSiteSettings = () => useContext(SiteSettingsContext);
