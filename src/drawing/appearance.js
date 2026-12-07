export const APPEARANCE_KEY = 'kartenpause.drawingAppearance';
export const DEFAULT_APPEARANCE = Object.freeze({ lineWidth: 3, lineColor: '#176c65', areaColor: '#176c65' });

export function normalizeAppearance(value = {}) {
  const color = key => /^#[0-9a-f]{6}$/i.test(value?.[key]) ? value[key].toLowerCase() : DEFAULT_APPEARANCE[key];
  return {
    lineWidth: Number.isFinite(value?.lineWidth) && value.lineWidth >= 1 && value.lineWidth <= 12 ? value.lineWidth : DEFAULT_APPEARANCE.lineWidth,
    lineColor: color('lineColor'), areaColor: color('areaColor')
  };
}

let appearance = { ...DEFAULT_APPEARANCE };
try { appearance = normalizeAppearance(JSON.parse(window.localStorage.getItem(APPEARANCE_KEY))); } catch { /* Defaults also work without storage. */ }
export const getAppearance = () => ({ ...appearance });
export function setAppearance(value) {
  appearance = normalizeAppearance({ ...appearance, ...value });
  try { window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(appearance)); } catch { /* Keep session settings when storage is unavailable. */ }
  document.dispatchEvent(new CustomEvent('drawingappearancechange'));
}
export const resetAppearance = () => setAppearance(DEFAULT_APPEARANCE);
