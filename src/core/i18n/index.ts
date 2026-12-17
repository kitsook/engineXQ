import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en.json';
import zhCN from './locales/zh-CN.json';
import zhTW from './locales/zh-TW.json';

export type SupportedLanguage = 'zh-TW' | 'zh-CN' | 'en';

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = ['zh-TW', 'zh-CN', 'en'] as const;

const LANGUAGE_STORAGE_KEY = 'enginexq.language';

export function detectInitialLanguage(): SupportedLanguage {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved === 'zh-TW' || saved === 'zh-CN' || saved === 'en') {
      return saved;
    }
    const navLang = (window.navigator.language || '').toLowerCase();
    if (
      navLang.startsWith('zh-tw') ||
      navLang.startsWith('zh-hk') ||
      navLang.startsWith('zh-mo') ||
      navLang.includes('hant')
    ) {
      return 'zh-TW';
    }
    if (navLang.startsWith('zh')) {
      return 'zh-CN';
    }
  }
  return 'en';
}

export function syncDocumentLanguage(lang: SupportedLanguage): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  }
}

const initialLanguage = detectInitialLanguage();

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    'zh-TW': { translation: zhTW },
    'zh-CN': { translation: zhCN },
  },
  lng: initialLanguage,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

syncDocumentLanguage(initialLanguage);

export default i18n;
