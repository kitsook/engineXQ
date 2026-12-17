import { Grid, Volume2, VolumeX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PiecePreview } from '@/components/board/Piece';
import { useUiStore } from '@/store/uiStore';
import { BOARD_THEME_LIST } from '@/themes/boardThemes';
import { PIECE_THEME_LIST } from '@/themes/pieceThemes';

export function ThemePicker() {
  const { t } = useTranslation();
  const boardThemeId = useUiStore((s) => s.boardThemeId);
  const pieceThemeId = useUiStore((s) => s.pieceThemeId);
  const soundEnabled = useUiStore((s) => s.soundEnabled);
  const showCoordinates = useUiStore((s) => s.showCoordinates);
  const setBoardTheme = useUiStore((s) => s.setBoardTheme);
  const setPieceTheme = useUiStore((s) => s.setPieceTheme);
  const toggleSound = useUiStore((s) => s.toggleSound);
  const toggleCoordinates = useUiStore((s) => s.toggleCoordinates);

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto pr-0.5">
      {/* Board Themes */}
      <section>
        <h3 className="mb-2 text-xs font-semibold tracking-wider text-stone-400 uppercase">
          {t('themes.boardLabel')}
        </h3>
        <div className="grid grid-cols-2 gap-2">
          {BOARD_THEME_LIST.map((theme) => {
            const active = theme.id === boardThemeId;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => setBoardTheme(theme.id)}
                className={`flex items-center gap-2.5 rounded-lg border p-2 text-left transition ${
                  active
                    ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                    : 'border-stone-700/80 bg-stone-900/70 text-stone-300 hover:border-stone-600'
                }`}
              >
                <span className="flex h-7 w-7 shrink-0 overflow-hidden rounded-md border border-stone-600">
                  <span className="w-1/2" style={{ backgroundColor: theme.swatch[0] }} />
                  <span className="w-1/2" style={{ backgroundColor: theme.swatch[2] }} />
                </span>
                <span className="truncate text-xs font-medium">{t(theme.nameKey)}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Piece Themes */}
      <section>
        <h3 className="mb-2 text-xs font-semibold tracking-wider text-stone-400 uppercase">
          {t('themes.pieceLabel')}
        </h3>
        <div className="grid grid-cols-1 gap-2">
          {PIECE_THEME_LIST.map((theme) => {
            const active = theme.id === pieceThemeId;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => setPieceTheme(theme.id)}
                className={`flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left transition ${
                  active
                    ? 'border-amber-500 bg-amber-500/15 text-amber-100'
                    : 'border-stone-700/80 bg-stone-900/70 text-stone-300 hover:border-stone-600'
                }`}
              >
                <span className="text-xs font-medium">{t(theme.nameKey)}</span>
                <PiecePreview theme={theme} />
              </button>
            );
          })}
        </div>
      </section>

      {/* Board Toggles */}
      <section className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={toggleCoordinates}
          className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${
            showCoordinates
              ? 'border-amber-600/70 bg-amber-900/30 text-amber-100'
              : 'border-stone-700 bg-stone-900 text-stone-400'
          }`}
        >
          <Grid className="h-4 w-4" />
          <span>{t('actions.coords')}</span>
        </button>

        <button
          type="button"
          onClick={toggleSound}
          className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition ${
            soundEnabled
              ? 'border-amber-600/70 bg-amber-900/30 text-amber-100'
              : 'border-stone-700 bg-stone-900 text-stone-400'
          }`}
        >
          {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          <span>{t(soundEnabled ? 'actions.soundOn' : 'actions.soundOff')}</span>
        </button>
      </section>
    </div>
  );
}
