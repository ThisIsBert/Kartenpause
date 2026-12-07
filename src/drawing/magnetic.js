import { bindText, t, tr } from '../i18n.js';
import L from 'leaflet';
import { setBusy } from './busy.js';
import { cropSearch } from './magnetic-path.js';
import { getAppearance } from './appearance.js';
import { removeSpurs } from './path-cleanup.js';
import { polygonHit, edgePath } from './polygon-follow.js';
import { createBasemapCoordinates } from './basemap-source.js';

export function densifyPixels(points) {
  const result = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    for (let j = 0; j < steps; j++) result.push(a.map((v, axis) => v + (b[axis] - v) * j / steps));
  }
  if (points.length) result.push(points.at(-1));
  return result;
}

export function createMagneticTool({ map, renderer, getOriginalRaster, getBasemapRaster, getObjects, project, unproject, onState, onComplete }) {
  const el = id => document.getElementById(id), group = L.layerGroup().addTo(map);
  let enabled = false, source = null, anchors = [], segments = [], preview = null, worker = null, target = null;
  let picking = false, color = null, generation = 0, closing = false, moveFrame = 0, mouse = null;
  let color2 = null;
  let hoverTimer = 0, hoverPoint = null, committing = false, hoverPreview = false;
  function clearHover() {
    clearTimeout(hoverTimer); hoverTimer = 0; hoverPoint = null;
  }
  function leave() {
    clearHover(); hideLoupe();
    if (hoverPreview && !committing) {
      stopSearch(); preview = null; target = null; hoverPreview = false; changed();
    }
  }
  function scheduleHover() {
    if (hoverTimer || !hoverPoint) return;
    hoverTimer = setTimeout(() => {
      hoverTimer = 0;
      if (!enabled || picking || mapMoving || committing || !anchors.length) { clearHover(); return; }
      if (worker) { scheduleHover(); return; }
      const ll = hoverPoint; hoverPoint = null;
      try {
        ensureSource();
        let point;
        if (source.vector) point = snap(ll);
        else {
          const raster = currentRaster(), pixel = raster.latLngToPixel(ll);
          if (!pixel) { leave(); return; }
          const rounded = pixel.map(Math.round);
          if (raster.raster.data[(rounded[1] * raster.raster.width + rounded[0]) * 4 + 3] < 128) { leave(); return; }
          point = source.basemap ? source.latLngToPixel(raster.pixelToLatLng(rounded)) : rounded;
        }
        const previous = target || anchors.at(-1);
        if (map.latLngToContainerPoint(source.pixelToLatLng(previous)).distanceTo(map.latLngToContainerPoint(source.pixelToLatLng(point))) < 3) return;
        request(point, false, false, true);
      } catch { /* Hover outside an available source is harmless. */ }
    }, 80);
  }
  function commitPoint(point) {
    clearHover();
    if (committing) return;
    if (preview && target && target.every((v, i) => Math.abs(v - point[i]) < 1e-7)) accept();
    else request(point, false, true);
  }
  const boundaryMode = () => el('magneticColorMode').value === 'boundary';
  const loupe = document.createElement('canvas');
  loupe.id = 'magneticLoupe'; loupe.width = 104; loupe.height = 104; loupe.hidden = true;
  loupe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(loupe);
  function hideLoupe() {
    cancelAnimationFrame(moveFrame); moveFrame = 0; mouse = null; loupe.hidden = true;
  }
  map.getContainer().addEventListener('mouseleave', leave);
  window.addEventListener('blur', leave);
  document.addEventListener('scroll', leave, true);
  let segmentHandler = null;
  let mapMoving = false, basemapRaster = null, basemapDirty = true;
  const basemapMode = () => el('magneticSource').value === 'basemap';
  const pixelUnit = () => basemapMode() ? t('Kartenpixel') : t('Originalpixel');
  const outsideMessage = () => basemapMode() ? t('Außerhalb des aktuellen Kartenausschnitts. Bitte die Karte verschieben oder herauszoomen.') : t('Außerhalb der Karte/Vorlage');
  map.on('movestart zoomstart', () => { mapMoving = true; leave(); });
  map.on('moveend zoomend resize', () => {
    mapMoving = false;
    basemapDirty = true;
  });
  map.on('layeradd layerremove', e => {
    if (e.layer instanceof L.TileLayer || e.layer.options?.isBasemap) basemapDirty = true;
  });
  const vectorMode = () => el('magneticSource').value === 'polygon';
  const screen = p => { const q = map.project(unproject(p)); return [q.x, q.y]; };
  function snap(ll, exact = false) {
    const p = map.project(ll), position = [p.x, p.y];
    const found = polygonHit(getObjects(), position, screen);
    return exact ? project(ll) : found?.hit.point || project(ll);
  }
  const status = text => { bindText(el('magneticStatus'), typeof text === 'function' ? text : () => text); };
  const path = () => {
    const points = segments.flatMap((segment, i) => i ? segment.slice(1) : segment);
    return source?.vector ? points : removeSpurs(points);
  };
  function paint() {
    group.clearLayers();
    if (!enabled || !source) return;
    const line = (points, color, dashArray) => L.polyline((source.vector || source.basemap ? points : densifyPixels(points)).map(source.pixelToLatLng), {
      renderer, color, weight: getAppearance().lineWidth, dashArray, interactive: false
    }).addTo(group);
    if (segments.length) line(path(), getAppearance().lineColor);
    if (preview) line(preview, '#df6e12', '5 5');
    for (const anchor of anchors) L.circleMarker(source.pixelToLatLng(anchor), { renderer, color: '#fff', fillColor: '#176c65', fillOpacity: 1, weight: 1, radius: 4, interactive: false }).addTo(group);
    if (target) L.circleMarker(source.pixelToLatLng(target), { renderer, color: '#df6e12', fillOpacity: .4, weight: 1, radius: 5, interactive: false }).addTo(group);
  }
  const canClose = () => anchors.length + (preview ? 1 : 0) >= 3 && !worker && !picking;
  document.addEventListener('drawingappearancechange', paint);
  function changed() {
    el('magneticRasterSettings').hidden = vectorMode();
    el('basemapFollowHelp').hidden = !basemapMode();
    bindText(el('magneticRadiusValue'), () => el('magneticRadius').value + ' ' + pixelUnit());
    bindText(el('magneticFidelityValue'), () => el('magneticFidelity').value + ' %');
    bindText(el('magneticGapValue'), () => Number(el('magneticGap').value) ? el('magneticGap').value + ' ' + pixelUnit() : t('Aus'));
    el('polygonFollowHelp').hidden = !vectorMode();
    el('magneticSource').disabled = anchors.length > (segmentHandler ? 1 : 0) || !!preview || !!worker;
    el('magneticClose').disabled = !canClose();
    el('magneticPick').setAttribute('aria-pressed', String(picking === 1));
    el('magneticPick2').setAttribute('aria-pressed', String(picking === 2));
    el('magneticSecondColor').hidden = !boundaryMode();
    for (const [sample, suffix] of [[color, ''], [color2, '2']]) {
      const hex = sample ? '#' + sample.map(v => v.toString(16).padStart(2, '0')).join('') : '—';
      el('magneticClearColor' + suffix).hidden = !sample;
      bindText(el('magneticColor' + suffix), () => hex);
      el('magneticSwatch' + suffix).style.backgroundColor = sample ? `rgb(${sample.join(',')})` : '';
      el('magneticSwatch' + suffix).classList.toggle('empty', !sample);
    }
    map.getContainer().classList.toggle('magnetic-picking', enabled && !!picking);
    if (!enabled || !picking || vectorMode()) hideLoupe();
    paint(); onState();
  }
  function stopSearch() { committing = false; generation++; worker?.terminate(); worker = null; setBusy('magnetic', false); }
  function reset() {
    clearHover(); hoverPreview = false; stopSearch(); anchors = []; segments = []; preview = null; target = null; closing = false; picking = false;
    if (source?.basemap) source = null;
    basemapRaster = null; basemapDirty = true;
    status(''); changed();
  }
  function ensureSource() {
    if (basemapMode()) {
      if (mapMoving) throw new Error(t('Bitte warten, bis die Kartenbewegung beendet ist.'));
      if (basemapDirty || !basemapRaster) {
        const next = getBasemapRaster();
        basemapRaster = next; basemapDirty = false;
      }
      if (!source) source = createBasemapCoordinates(basemapRaster);
      source.pixelScale = Math.min(source.pixelScale, 2 ** (source.zoom - basemapRaster.zoom));
    } else if (!source) {
      source = vectorMode() ? { vector: true, pixelToLatLng: unproject, latLngToPixel: project } : getOriginalRaster();
    }
    return source;
  }
  const currentRaster = () => source.basemap ? basemapRaster : source;
  function request(end, close = false, autoAccept = false, hover = false) {
    stopSearch(); committing = autoAccept; hoverPreview = hover; preview = null; target = end; closing = close;
    try {
      ensureSource();
      if (source.vector) {
        preview = edgePath(getObjects(), anchors.at(-1), end, screen);
        status(close ? t('Schließstrecke ermittelt. Polygon wird übernommen.') : t('Vorschau folgt dem Mauszeiger. Klicken übernimmt den Abschnitt.'));
        if (autoAccept) accept();
        changed(); return;
      }
      const rasterSource = currentRaster();
      const searchPoint = p => source.basemap ? rasterSource.latLngToPixel(source.pixelToLatLng(p), .5) : p;
      const start = searchPoint(anchors.at(-1)), finish = searchPoint(end);
      if (!start || !finish) throw new Error(t('Für den nächsten Abschnitt müssen letzter Anker und Ziel im Kartenausschnitt liegen. Bitte die Karte verschieben oder herauszoomen; die Zeichnung bleibt erhalten.'));
      const crop = cropSearch(rasterSource.raster, start, finish, Number(el('magneticRadius').value));
      const requestId = generation;
      worker = new Worker(new URL('./magnetic-worker.js', import.meta.url), { type: 'module' });
      setBusy('magnetic', !hover);
      worker.onmessage = ({ data }) => {
        if (requestId !== generation) return;
        worker.terminate(); worker = null;
        setBusy('magnetic', false);
        if (data.error) status(data.error);
        else {
          preview = data.result.pixels.map(p => {
            const pixel = [p[0] + crop.offset[0], p[1] + crop.offset[1]];
            return source.basemap ? source.latLngToPixel(rasterSource.pixelToLatLng(pixel)) : pixel;
          });
          // Keep shared anchor coordinates exact across independently searched segments.
          preview[0] = [...anchors.at(-1)]; preview[preview.length - 1] = [...end];
          const { bridges, longestGap } = data.result;
          status(() => {
            const detection = bridges
              ? tr`Lücken überbrückt: ${bridges}. Längste Unterbrechung: ${Math.ceil(longestGap - 1e-9)} ${pixelUnit()}. Bitte den Verlauf prüfen.`
              : t('Zusammenhängender Linienverlauf gefunden.');
            return detection + ' ' + (close ? t('Schließstrecke ermittelt. Polygon wird übernommen.') : t('Vorschau folgt dem Mauszeiger. Klicken übernimmt den Abschnitt.'));
          });
        }
        committing = false;
        if (autoAccept && preview) accept();
        changed();
      };
      worker.onerror = () => { if (requestId !== generation) return; stopSearch(); status(t('Die Suche konnte nicht ausgeführt werden. Bitte erneut versuchen.')); changed(); };
      worker.postMessage({ raster: crop.raster, start: crop.start, end: crop.end,
        radius: Number(el('magneticRadius').value), color, color2: boundaryMode() ? color2 : null, tolerance: Number(el('magneticTolerance').value),
        fidelity: Number(el('magneticFidelity').value), maxGap: Number(el('magneticGap').value) }, [crop.raster.data.buffer]);
      status(source.basemap ? tr`Suche in der Basiskarte (Zoom ${rasterSource.zoom}) …` : t('Suche in den Originalpixeln …'));
    } catch (error) { stopSearch(); status(error.message); }
    changed();
  }
  function complete(closed) {
    const pixels = closed && !source.vector ? removeSpurs(path(), 1e-7, true) : path();
    if (pixels.length < (closed ? 4 : 2)) return;
    const result = { pixels, source, closed };
    reset(); onComplete(result);
  }
  function accept() {
    if (!preview || worker || picking) return;
    clearHover(); committing = false; hoverPreview = false;
    if (segmentHandler) {
      const pixels = preview, end = target;
      preview = null; target = null; anchors = [end]; segments = []; closing = false;
      segmentHandler({ pixels, source }); changed(); return;
    }
    segments.push(preview); anchors.push(target); preview = null; target = null;
    if (closing) complete(true);
    else { status(t('Abschnitt übernommen. Nächsten Anker setzen oder mit „Fertig“ die Linie abschließen.')); changed(); }
  }
  function reject() { clearHover(); hoverPreview = false; stopSearch(); preview = null; target = null; closing = false; status(t('Vorschau verworfen. Einen neuen Endanker oder einen näheren Zwischenanker setzen.')); changed(); }
  function recompute() { if (target && anchors.length) request(target, closing, closing); else changed(); }
  el('magneticSource').onchange = () => {
    const previousSource = source;
    const seedPoint = segmentHandler && anchors.length ? source.pixelToLatLng(anchors.at(-1)) : null;
    reset(); source = null; color = null; color2 = null;
    try {
      if (seedPoint) { ensureSource(); anchors = [source.vector ? snap(seedPoint, true) : source.latLngToPixel(seedPoint, .5)]; if (!anchors[0]) { anchors = []; throw new Error(outsideMessage()); } }
      status(vectorMode() ? t('Startpunkt setzen. Nahe Linien und Flächenränder werden erkannt.') : basemapMode() ? t('Passend zoomen, dann Startanker auf eine Linie der Basiskarte setzen.') : t('Startanker auf die Bildlinie setzen.'));
    } catch (error) {
      if (seedPoint) {
        source = previousSource;
        el('magneticSource').value = source.vector ? 'polygon' : source.basemap ? 'basemap' : 'raster';
        anchors = [source.latLngToPixel(seedPoint, .5)];
      }
      status(error.message);
    }
    changed();
  };
  el('magneticClose').onclick = () => {
    if (!canClose()) return;
    if (preview) accept();
    request(anchors[0], true, true);
  };
  el('magneticPick').onclick = () => {
    picking = picking === 1 ? false : 1;
    hideLoupe(); status(''); changed();
  };
  el('magneticClearColor').onclick = () => { color = null; picking = false; recompute(); };
  el('magneticPick2').onclick = () => {
    if (!boundaryMode()) return;
    picking = picking === 2 ? false : 2; hideLoupe(); status(''); changed();
  };
  el('magneticColorMode').onchange = () => { picking = false; hideLoupe(); status(''); recompute(); };
  el('magneticClearColor2').onclick = () => { color2 = null; picking = false; recompute(); };
  for (const id of ['magneticRadius', 'magneticTolerance', 'magneticFidelity', 'magneticGap']) {
    el(id).oninput = () => {
      bindText(el(`${id}Value`), () => id === 'magneticGap' && !Number(el(id).value) ? t('Aus')
        : el(id).value + (['magneticRadius', 'magneticGap'].includes(id) ? ' ' + pixelUnit() : id === 'magneticFidelity' ? ' %' : ''));
    };
    el(id).onchange = recompute;
  }
  return {
    get pendingSegment() { return !!preview || !!target || !!worker || !!picking; },
    get isPicking() { return !!picking; },
    get canConnect() { return !worker && !picking; },
    toAnchor(ll, { autoAccept = false } = {}) {
      ensureSource(); const point = source.vector ? snap(ll, true) : source.latLngToPixel(ll, .5);
      if (!point) throw new Error(tr`${outsideMessage()}${t(' Bitte manuell verbinden.')}`);
      clearHover();
      if (!anchors.length) return; // Accepting the preview may already have reached B.
      request(point, false, autoAccept);
    },
    setSegmentHandler(handler) { segmentHandler = handler; },
    seed(ll) {
      ensureSource();
      const point = source.vector ? snap(ll, true) : source.latLngToPixel(ll, .5);
      if (!point) throw new Error(tr`${outsideMessage()}${t(' Hier bitte manuell zeichnen.')}`);
      stopSearch(); anchors = [point]; segments = []; preview = null; target = null; closing = false; picking = false; changed();
    },
    get hasDraft() { return anchors.length > 0 || !!worker; },
    get canFinish() { return segments.length > 0 && !committing && !picking; },
    get canUndo() { return anchors.length > 0; },
    setEnabled(value) {
      if (value === enabled) return;
      enabled = value;
      if (!enabled) { reset(); source = null; cancelAnimationFrame(moveFrame); moveFrame = 0; }
      else {
        status(vectorMode() ? t('Startpunkt setzen. Nahe Linien und Flächenränder werden erkannt.') : t('Startanker auf die Bildlinie setzen oder zuerst mit der Farbpipette eine Linienfarbe aufnehmen.'));
      }
      changed();
    },
    click(ll, modifiers = {}) {
      try {
        ensureSource();
        if (source.vector) {
          const point = snap(ll);
          if (!anchors.length) { anchors = [point]; status(t('Startpunkt gesetzt. Maus bewegen für eine Vorschau, klicken zum Übernehmen.')); changed(); return; }
          commitPoint(point); return;
        }
        const rasterSource = currentRaster();
        const pixel = rasterSource.latLngToPixel(ll);
        if (!pixel) { status(outsideMessage()); return; }
        const rounded = pixel.map(Math.round), index = (rounded[1] * rasterSource.raster.width + rounded[0]) * 4;
        if (rasterSource.raster.data[index + 3] < 128) { status(source.basemap ? t('Hier fehlen Kartenpixel. Bitte auf eine geladene Kartenlinie klicken.') : t('Dieses Bildpixel ist transparent. Bitte auf die sichtbare Bildlinie klicken.')); return; }
        if (picking) {
          const sample = [...rasterSource.raster.data.slice(index, index + 3)];
          if (picking === 2) color2 = sample; else color = sample;
          picking = false; status(t('Farbe aufgenommen.')); recompute(); return;
        }
        const point = source.basemap ? source.latLngToPixel(rasterSource.pixelToLatLng(rounded)) : rounded;
        if (!anchors.length) { anchors = [point]; status(t('Startpunkt gesetzt. Maus bewegen für eine Vorschau, klicken zum Übernehmen.')); changed(); }
        else {
          commitPoint(point);
        }
      } catch (error) { status(error.message); }
    },
    move(ll, event) {
      if (enabled && !picking && !mapMoving && anchors.length && !committing && !event?.buttons) {
        hoverPoint = ll; scheduleHover(); return;
      }
      if (!enabled || !picking || vectorMode() || mapMoving) { hideLoupe(); return; }
      const point = map.latLngToContainerPoint(ll), bounds = map.getContainer().getBoundingClientRect();
      mouse = { ll, x: event?.clientX ?? bounds.left + point.x, y: event?.clientY ?? bounds.top + point.y };
      if (moveFrame) return;
      moveFrame = requestAnimationFrame(() => {
        moveFrame = 0;
        if (!enabled || !picking || !mouse) return;
        try {
          ensureSource();
          const rasterSource = currentRaster(), pixel = rasterSource.latLngToPixel(mouse.ll), ctx = loupe.getContext('2d');
          if (!pixel) { loupe.hidden = true; return; }
          const [x, y] = pixel.map(Math.round);
          ctx.fillStyle = '#e9eceb'; ctx.fillRect(0, 0, loupe.width, loupe.height);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(rasterSource.canvas, x - 6, y - 6, 13, 13, 0, 0, 104, 104);
          // Outline the sample without covering the selected 8×8 pixel.
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#17221f'; ctx.strokeRect(45, 45, 14, 14);
          ctx.strokeStyle = '#fff'; ctx.strokeRect(46, 46, 12, 12);
          ctx.strokeStyle = '#ff5a00'; ctx.strokeRect(47, 47, 10, 10);
          // Prefer the right of the pointer; keep the loupe visible at viewport edges.
          const left = mouse.x + 24 + 106 <= window.innerWidth - 8 ? mouse.x + 24 : mouse.x - 130;
          loupe.style.left = Math.max(8, left) + 'px';
          loupe.style.top = Math.max(8, Math.min(mouse.y + 16, window.innerHeight - 114)) + 'px';
          loupe.hidden = false;
        } catch (error) { loupe.hidden = true; status(error.message); }
      });
    },
    undo() {
      if (target || preview || worker) reject();
      else { segments.pop(); anchors.pop(); if (!anchors.length && source?.basemap) source = null; status(t('Letzten Anker zurückgenommen.')); changed(); }
    },
    enter() { if (picking) return; if (preview) accept(); else if (segments.length && !worker && !target) complete(false); },
    finish() { if (segments.length && !committing && !picking) { clearHover(); stopSearch(); preview = null; target = null; complete(false); } },
    cancel: reset
  };
}
