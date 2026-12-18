export interface ResultBadge {
  text: string;
  className: string;
}

/**
 * Formats a standard PGN game result token ('1-0', '0-1', '1/2-1/2', '*')
 * into a localized, color-coded UI badge label.
 */
export function formatGameResultBadge(
  result: string,
  t: (key: string) => string,
): ResultBadge {
  if (result === '1-0') {
    return {
      text: t('library.resultRedWin'),
      className: 'border-red-700/60 bg-red-950/60 text-red-200',
    };
  }
  if (result === '0-1') {
    return {
      text: t('library.resultBlackWin'),
      className: 'border-sky-700/60 bg-sky-950/60 text-sky-200',
    };
  }
  if (result === '1/2-1/2') {
    return {
      text: t('library.resultDraw'),
      className: 'border-stone-600 bg-stone-800 text-stone-200',
    };
  }
  return {
    text: t('library.resultUnknown'),
    className: 'border-stone-700 bg-stone-900 text-stone-400',
  };
}
