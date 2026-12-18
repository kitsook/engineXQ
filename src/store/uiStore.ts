import { create } from 'zustand';
import { soundManager } from '@/core/audio/soundEffects';
import i18n, {
  detectInitialLanguage,
  syncDocumentLanguage,
  type SupportedLanguage,
} from '@/core/i18n';
import type { BoardThemeId } from '@/themes/boardThemes';
import type { PieceThemeId } from '@/themes/pieceThemes';

export type NotationFormat = 'traditional' | 'iccs';
export type PortraitTab = 'moves' | 'analysis' | 'review' | 'appearance';

interface PersistedUiPrefs {
  language: SupportedLanguage;
  boardThemeId: BoardThemeId;
  pieceThemeId: PieceThemeId;
  notationFormat: NotationFormat;
  flipped: boolean;
  soundEnabled: boolean;
  showCoordinates: boolean;
}

const UI_STORAGE_KEY = 'enginexq.uiPrefs.v1';

function loadInitialPrefs(): PersistedUiPrefs {
  const initialLang = detectInitialLanguage();
  const defaults: PersistedUiPrefs = {
    language: initialLang,
    boardThemeId: 'classic-wood',
    pieceThemeId: 'traditional-carved',
    notationFormat: 'traditional',
    flipped: false,
    soundEnabled: true,
    showCoordinates: true,
  };

  if (typeof window === 'undefined') return defaults;

  try {
    const raw = window.localStorage.getItem(UI_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedUiPrefs> & { notationFormat?: string };
    return {
      ...defaults,
      ...parsed,
      language:
        parsed.language === 'zh-TW' || parsed.language === 'zh-CN' || parsed.language === 'en'
          ? parsed.language
          : defaults.language,
      notationFormat: parsed.notationFormat === 'iccs' ? 'iccs' : 'traditional',
    };
  } catch {
    return defaults;
  }
}

function savePrefs(prefs: PersistedUiPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export interface UiStoreState extends PersistedUiPrefs {
  activePortraitTab: PortraitTab;
  setLanguage: (language: SupportedLanguage) => void;
  setBoardTheme: (boardThemeId: BoardThemeId) => void;
  setPieceTheme: (pieceThemeId: PieceThemeId) => void;
  setNotationFormat: (notationFormat: NotationFormat) => void;
  toggleFlipped: () => void;
  setFlipped: (flipped: boolean) => void;
  toggleSound: () => void;
  toggleCoordinates: () => void;
  setActivePortraitTab: (tab: PortraitTab) => void;
}

const initialPrefs = loadInitialPrefs();
void i18n.changeLanguage(initialPrefs.language);
syncDocumentLanguage(initialPrefs.language);
if (!initialPrefs.soundEnabled) {
  soundManager.setMuted(true);
}

function extractPersisted(s: UiStoreState): PersistedUiPrefs {
  return {
    language: s.language,
    boardThemeId: s.boardThemeId,
    pieceThemeId: s.pieceThemeId,
    notationFormat: s.notationFormat,
    flipped: s.flipped,
    soundEnabled: s.soundEnabled,
    showCoordinates: s.showCoordinates,
  };
}

export const useUiStore = create<UiStoreState>((set, get) => ({
  ...initialPrefs,
  activePortraitTab: 'moves',

  setLanguage: (language) => {
    void i18n.changeLanguage(language);
    syncDocumentLanguage(language);
    set({ language });
    savePrefs(extractPersisted(get()));
  },

  setBoardTheme: (boardThemeId) => {
    set({ boardThemeId });
    savePrefs(extractPersisted(get()));
  },

  setPieceTheme: (pieceThemeId) => {
    set({ pieceThemeId });
    savePrefs(extractPersisted(get()));
  },

  setNotationFormat: (notationFormat) => {
    set({ notationFormat });
    savePrefs(extractPersisted(get()));
  },

  toggleFlipped: () => {
    set((s) => ({ flipped: !s.flipped }));
    savePrefs(extractPersisted(get()));
  },

  setFlipped: (flipped) => {
    set({ flipped });
    savePrefs(extractPersisted(get()));
  },

  toggleSound: () => {
    const nextEnabled = !get().soundEnabled;
    soundManager.setMuted(!nextEnabled);
    if (nextEnabled) {
      soundManager.unlock();
    }
    set({ soundEnabled: nextEnabled });
    savePrefs(extractPersisted(get()));
  },

  toggleCoordinates: () => {
    set((s) => ({ showCoordinates: !s.showCoordinates }));
    savePrefs(extractPersisted(get()));
  },

  setActivePortraitTab: (activePortraitTab) => set({ activePortraitTab }),
}));
