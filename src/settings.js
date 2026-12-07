import { getLanguage, setLanguage } from './i18n.js';
import { getAppearance, setAppearance, resetAppearance } from './drawing/appearance.js';

export function setupSettings() {
  const dialog = document.getElementById('settingsDialog');
  const select = document.getElementById('languageSelect');
  select.value = getLanguage();
  const width = document.getElementById('drawingLineWidth');
  const lineColor = document.getElementById('drawingLineColor');
  const areaColor = document.getElementById('drawingAreaColor');
  function syncAppearance() {
    const appearance = getAppearance();
    width.value = appearance.lineWidth;
    document.getElementById('drawingLineWidthValue').textContent = `${appearance.lineWidth} px`;
    lineColor.value = appearance.lineColor;
    areaColor.value = appearance.areaColor;
  }
  syncAppearance();
  width.addEventListener('input', () => setAppearance({ lineWidth: Number(width.value) }));
  lineColor.addEventListener('input', () => setAppearance({ lineColor: lineColor.value }));
  areaColor.addEventListener('input', () => setAppearance({ areaColor: areaColor.value }));
  document.addEventListener('drawingappearancechange', syncAppearance);
  document.getElementById('resetDrawingAppearance').addEventListener('click', resetAppearance);
  document.getElementById('openSettings').addEventListener('click', () => {
    select.value = getLanguage();
    dialog.showModal();
  });
  select.addEventListener('change', () => setLanguage(select.value));
  // Dialog keys must not trigger drawing shortcuts behind the modal.
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('click', event => {
    const bounds = dialog.getBoundingClientRect();
    if (event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) dialog.close();
  });
}
