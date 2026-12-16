import { bindAttribute, bindText, getLanguage, getLocale, localizeDocument, localizeMapControls, t, tr, untranslated } from './i18n.js';
import { setupSettings } from './settings.js';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import proj4 from 'proj4';
import {
  createIcons,
  Crosshair,
  FolderOpen,
  MapPinPlus,
  Pencil,
  Save,
  Scan,
  Trash2,
  X, Check, Search, Pipette, CircleX, MousePointer2, MapPin, Slash, Pentagon, Spline, Circle, Magnet, WandSparkles, MapPinned, Undo2, Redo2, Settings
} from 'lucide';
import { GeoFit, evaluate, predictor, invertMatrix, matrixFor } from './geo/geo-fit.js';
import { fixedProjections } from './geo/projections.js';
import { adaptiveMesh } from './geo/adaptive-mesh.js';
import { ProjectionSearch } from './geo/projection-search.js';
import { ThinPlateSpline } from './geo/thin-plate-spline.js';
import { validWaterFit } from './geo/water-fit.js';
import './styles.css';
import { setupWorkspace } from './workspace.js';
import { createDrawingEditor } from './drawing/editor.js';
import { createRasterInverse } from './drawing/raster-source.js';
import { createBasemapRaster } from './drawing/basemap-source.js';
import { createReferenceLayer } from './maps/reference-layer.js';
import { sourceFromTriangles } from './geo/reference-capture.js';


    localizeDocument();
    setupSettings();
    const map = L.map('map', { preferCanvas: true, minZoom: 0, maxZoom: 19 }).setView([51.1, 10.3], 6);

    const basemaps = {
      reference: createReferenceLayer(getLanguage(), unavailable => {
        const notice = document.getElementById('basemapNotice');
        notice.hidden = !unavailable;
        bindText(notice, () => unavailable ? t('Referenzkarte nicht vollständig verfügbar. Bitte Internetverbindung prüfen oder eine andere Basiskarte wählen.') : '');
      }),
      osm: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, crossOrigin: true,
        attribution: t('&copy; OpenStreetMap-Mitwirkende')
      })
    };
    let activeBasemap = basemaps.reference.addTo(map);

    const candidates = [...fixedProjections];
    const fixedCodes = candidates.map(c => c.code);

    const els = {
      file: document.getElementById('file'), opacity: document.getElementById('opacity'), opacityValue: document.getElementById('opacityValue'),
      status: document.getElementById('status'), basemap: document.getElementById('basemap')
    };

    let image = null;
    let sourceDefaultsHaveImage = false;
    let imageName = '';
    let imageData = '';
    let points = [], nextPointId = 1, capture = null, busy = false;
    let fitted = false, alignmentDirty = false, imageLoadVersion = 0, cancelFit = null;
    let transformMode = 'projection', tpsCorrection = null;
    let currentCrsIndex = 3, rotation = 0, renderMesh = 20;
    const ui = Object.fromEntries(['projectionChoice','tpsMode','workspace','showSource','showResiduals','sourceFit','addPoint','cancelPoint','clearPoints','captureStatus','pointList','metrics','fitCrs','automationInfo','saveProject','loadProject','projectFile','notice','renderNote','alignmentLabel','cancelSearch'].map(id => [id, document.getElementById(id)]));
    const choices = [
      ...fixedProjections,
      ...Object.entries(ProjectionSearch.names).map(([family,label])=>({code:'CUSTOM:'+family,label,variable:true}))
    ];
    for (const {code,label,variable} of choices) {
      const option = new Option('',code);
      ui.projectionChoice.add(option);
      bindText(option,()=>t(label)+(variable?t(' · variabel'):''));
    }
    const sourceMap = L.map('sourceMap', {
      crs: L.CRS.Simple,
      minZoom: -8,
      maxZoom: 5,
      zoomSnap: .25,
      zoomAnimation: false,
      markerZoomAnimation: false,
      fadeAnimation: false,
      scrollWheelZoom: 'center',
      doubleClickZoom: 'center',
      touchZoom: 'center'
    }).setView([0,0], 0);
    const sourceMarks = L.layerGroup().addTo(sourceMap), targetMarks = L.layerGroup().addTo(map), residualMarks = L.layerGroup().addTo(map);
    let sourceLayer = null;
    let imageCenter = L.latLng(51.1, 10.3);
    let halfWidthSource = null;

    function currentCrs() { return candidates[currentCrsIndex]; }

    let geometry = null, diagnostics = null, comparison = null;
    const waterFit = document.getElementById('waterFit');
    const closeSource = document.getElementById('closeSource');
    const compareFit = document.getElementById('compareFit');
    const waterOptions = Array.from(waterFit.querySelectorAll('input'));
    const selectedWater = () => waterOptions.filter(el=>el.checked).map(el=>el.value);
    function selectWater(types=[]) {
      for (const el of waterOptions) el.checked=types.includes(el.value);
    }

    function uvToLatLng(u,v,g=geometry) {
      const point = (tpsCorrection?.transform || g.predict)(u,v);
      return L.latLng(point.lat,point.lon);
    }

    class WarpedImageLayer extends L.Layer {
      onAdd(map) {
        this._map = map;
        this._canvas = L.DomUtil.create('canvas', 'leaflet-warped-image-layer leaflet-zoom-animated');
        this._canvas.style.position = 'absolute';
        this._canvas.style.pointerEvents = 'none';
        map.getPanes().overlayPane.appendChild(this._canvas);
        map.on('move resize viewreset', this.redraw, this);
        map.on('zoomstart', this._startZoom, this);
        map.on('zoomanim', this._animateZoom, this);
        map.on('zoom', this._updateZoom, this);
        map.on('zoomend', this._endZoom, this);
        this.redraw();
      }
      onRemove(map) {
        map.off('move resize viewreset', this.redraw, this);
        map.off('zoomstart', this._startZoom, this);
        map.off('zoomanim', this._animateZoom, this);
        map.off('zoom', this._updateZoom, this);
        map.off('zoomend', this._endZoom, this);
        this._canvas.remove();
      }
      _startZoom() { this._zooming = true; }
      _animateZoom(event) {
        if (!this._origin || !this._canvas) return;
        const map = this._map, scale = map.getZoomScale(event.zoom, this._renderZoom);
        // Same pixel origin and CSS transition as Leaflet's vector/tile renderers.
        // containerPointToLayerPoint(0,0) is the negative map-pane displacement.
        const origin = map.project(event.center, event.zoom).subtract(map.getSize().divideBy(2))
          .subtract(map.containerPointToLayerPoint([0, 0])).round();
        const offset = map.project(this._origin, event.zoom).subtract(origin);
        L.DomUtil.setTransform(this._canvas, offset, scale);
      }
      _updateZoom() {
        this._animateZoom({ center: this._map.getCenter(), zoom: this._map.getZoom() });
      }
      _endZoom() { this._zooming = false; this.redraw(); }
      redraw() {
        if (!this._map || !this._canvas || this._zooming) return;
        const map = this._map, size = map.getSize();
        this._renderZoom = map.getZoom();
        this._origin = map.containerPointToLatLng([0, 0]);
        this._canvas.width = size.x; this._canvas.height = size.y;
        this._canvas.style.width = size.x + 'px'; this._canvas.style.height = size.y + 'px';
        const topLeft = map.containerPointToLayerPoint([0, 0]);
        L.DomUtil.setPosition(this._canvas, topLeft);
        const ctx = this._canvas.getContext('2d');
        ctx.clearRect(0, 0, size.x, size.y);
        this._triangles = [];
        if (!image || !fitted || !document.getElementById('showRaster').checked || (capture?.fromOverlay && capture.phase === 'target')) return;
        ctx.globalAlpha = Number(els.opacity.value) / 100;
        ctx.imageSmoothingEnabled = !document.getElementById('pixelView').checked;

        // Leaflet's latLngToLayerPoint rounds to integers. Keep subpixels
        // until the browser rasterises the triangles.
        const origin=map.getPixelOrigin().add(topLeft);
        const mesh=adaptiveMesh((u,v)=>{
          const ll=uvToLatLng(u,v);
          if (Math.abs(ll.lat)>85.05112878) throw new Error(t('Außerhalb Web Mercator'));
          const {x,y}=map.project(ll).subtract(origin);
          return {x,y,lon:ll.lng};
        },image.naturalWidth,image.naturalHeight,size,renderMesh);
        this._triangles=mesh.triangles;
        for (const [a,b,c] of this._triangles) drawTriangle(ctx,image,a,b,c);
        bindText(ui.renderNote,()=>mesh.limited ? t('Maximale Rasterfeinheit erreicht.') :
          mesh.skipped ? tr`${mesh.skipped} Bilddreiecke außerhalb des darstellbaren Bereichs ausgelassen.` : '');
      }
    }

    function drawTriangle(ctx, img, s0, s1, s2) {
      const x0=s0.sx, y0=s0.sy, x1=s1.sx, y1=s1.sy, x2=s2.sx, y2=s2.sy;
      const X0=s0.x, Y0=s0.y, X1=s1.x, Y1=s1.y, X2=s2.x, Y2=s2.y;
      const den = x0*(y1-y2) + x1*(y2-y0) + x2*(y0-y1);
      if (Math.abs(den) < 1e-9) return;
      const a = (X0*(y1-y2) + X1*(y2-y0) + X2*(y0-y1)) / den;
      const c = (X0*(x2-x1) + X1*(x0-x2) + X2*(x1-x0)) / den;
      const e = (X0*(x1*y2-x2*y1) + X1*(x2*y0-x0*y2) + X2*(x0*y1-x1*y0)) / den;
      const b = (Y0*(y1-y2) + Y1*(y2-y0) + Y2*(y0-y1)) / den;
      const d = (Y0*(x2-x1) + Y1*(x0-x2) + Y2*(x1-x0)) / den;
      const f = (Y0*(x1*y2-x2*y1) + Y1*(x2*y0-x0*y2) + Y2*(x0*y1-x1*y0)) / den;
      ctx.save();
      ctx.beginPath(); ctx.moveTo(X0,Y0); ctx.lineTo(X1,Y1); ctx.lineTo(X2,Y2); ctx.closePath(); ctx.clip();
      ctx.setTransform(a,b,c,d,e,f);
      ctx.drawImage(img, 0, 0);
      ctx.restore();
    }

    const overlay = new WarpedImageLayer().addTo(map);

    function updateStatus(extra='') {
      const imageText = image ? tr`Bild: ${untranslated(imageName)} (${image.naturalWidth}×${image.naturalHeight} px)` : t('Noch kein Bild geladen.');
      const method = transformMode === 'projection+tps' ? t('Projektionsmodell mit TPS-Korrektur') : t('Projektionsmodell');
      const fitText = alignmentDirty ? t('\nReferenzpunkte geändert. Die bisherige Überlagerung bleibt bis zum erneuten Anpassen erhalten.') : fitted ? tr`\nMethode: ${method}\nAutomatisch angepasst.` : image ? t('\nNoch nicht angepasst. Referenzpunkte setzen und die Projektion automatisch anpassen.') : '';
      bindText(els.status, () => `${imageText}${fitText}${extra ? '\n' + extra : ''}`);
    }
    function showError(err) { bindText(ui.notice, () => t('Fehler: ') + t(err?.message || err)); }

    const appIcons = { Pipette, CircleX, Crosshair, FolderOpen, MapPinPlus, Pencil, Save, Scan, Trash2, X, Check, Search, MousePointer2, MapPin, Slash, Pentagon, Spline, Circle, Magnet, WandSparkles, MapPinned, Undo2, Redo2, Settings };
    function icons() { createIcons({ icons: appIcons }); }
    function formatDistance(value) {
      if (!Number.isFinite(value)) return t('nicht berechenbar');
      return value >= 1000 ? (value / 1000).toLocaleString(getLocale(), { maximumFractionDigits: 2 }) + ' km' : value.toLocaleString(getLocale(), { maximumFractionDigits: 1 }) + ' m';
    }
    function markerIcon(point, extra = '') {
      return L.divIcon({ className: `point-marker ${point.fit ? '' : 'control'} ${extra}`, html: `<span>${point.id}</span>`, iconSize: [32,32] });
    }
    function actionButton(icon, label, action) {
      const button = document.createElement('button'); button.className = 'icon'; button.type = 'button'; bindAttribute(button, 'title', () => label); bindAttribute(button, "aria-label", () => label);
      const glyph = document.createElement('i'); glyph.setAttribute('data-lucide', icon); button.appendChild(glyph); button.onclick = action; button.disabled = busy;
      return button;
    }
    function updateAvailability() {
      if (sourceDefaultsHaveImage !== !!image) {
        sourceDefaultsHaveImage = !!image;
        for (const id of ['magneticSource', 'wandSource']) {
          const select = document.getElementById(id);
          select.value = image ? 'raster' : 'basemap';
          select.dispatchEvent(new Event('change'));
        }
      }
      document.getElementById('enterDrawing').disabled = busy || !!capture;
      document.getElementById('cancelGeoreference').disabled = busy;
      bindText(document.getElementById('imageFilename'), () => imageName || t('Noch keine Karte/Vorlage geladen.'), false);
      for (const id of ['opacity', 'showRaster', 'pixelView']) document.getElementById(id).disabled = !image || !fitted;
      bindAttribute(document.getElementById('rasterControls'), 'title', () => fitted ? t('Darstellung der Karte/Vorlage') : t('Karte/Vorlage zuerst mit dem Werkzeug „Karte/Vorlage einpassen“ zuweisen'));
      const enough = points.filter(p => p.fit).length >= 3;
      ui.projectionChoice.disabled = ui.tpsMode.disabled = busy || !!capture;
      waterFit.disabled = busy || !!capture;
      compareFit.hidden = !comparison;
      compareFit.disabled = busy || !!capture;
      bindText(compareFit,()=>geometry?.water ? t('Ohne Gewässerabgleich anzeigen') : t('Mit Gewässerabgleich anzeigen'));
      ui.addPoint.disabled = !image || busy || !!capture;
      ui.clearPoints.disabled = !points.length || busy;
      ui.fitCrs.disabled = !image || !enough || busy || !!capture;
      ui.cancelSearch.hidden = !busy || !cancelFit; ui.cancelSearch.disabled = !busy || !cancelFit;
      ui.saveProject.disabled = !image || !fitted || alignmentDirty || busy || !!capture;
      closeSource.disabled = ui.showSource.disabled = busy || !!capture;
      ui.sourceFit.disabled = !image || busy;
      document.getElementById('zoomImage').disabled = !image || !fitted || busy;
      ui.cancelPoint.hidden = !capture;
      bindText(ui.alignmentLabel, () => alignmentDirty ? t('Anpassung aktualisieren') : fitted ? t('Automatisch angepasst') : t('Noch nicht angepasst'));
    }
    function invalidateResults({ keepAlignment = false } = {}) {
      comparison = null;
      diagnostics = null;
      alignmentDirty = keepAlignment && fitted;
      if (!alignmentDirty) { fitted = false; transformMode = 'projection'; tpsCorrection = null; }
      bindText(ui.automationInfo, () => points.length ? t('Referenzpunkte geändert. Anpassung neu berechnen.') : '');
    }
    function refresh() {
      overlay.redraw(); renderPoints(); updateStatus(); updateAvailability();
    }
    function pointsChanged(options) { invalidateResults(options); bindText(ui.notice, () => ''); refresh(); }
    function renderPoints() {
      sourceMarks.clearLayers(); targetMarks.clearLayers(); residualMarks.clearLayers(); ui.pointList.replaceChildren();
      let evaluation = null;
      if (image && fitted) {
        try { evaluation = evaluate(points,geometry,currentCrs().code,image.naturalWidth,image.naturalHeight,tpsCorrection?.transform); }
        catch (err) { showError(err); }
      }
      for (const point of points) {
        const row = document.createElement('tr'), number = document.createElement('td'), fitCell = document.createElement('td'), errorCell = document.createElement('td'), actions = document.createElement('td');
        bindText(number, () => point.id);
        const check = document.createElement('input'); check.type = 'checkbox'; check.checked = point.fit; check.disabled = busy || !!capture;
        bindAttribute(check, 'title', () => tr`Punkt ${point.id} für Anpassung verwenden`); bindAttribute(check, "aria-label", () => check.title);
        check.onchange = () => { point.fit = check.checked; pointsChanged({ keepAlignment: true }); }; fitCell.appendChild(check);
        const residual = evaluation?.rows.find(r => r.id === point.id);
        bindText(errorCell, () => residual ? `${formatDistance(residual.error)}${Number.isFinite(residual.pixelError)?' · '+residual.pixelError.toFixed(1)+' px':''}` : '—');
        bindAttribute(errorCell, 'title', () => point.fit ? t('Fit-Punkt') : t('Unabhängiger Kontrollpunkt'));
        const edit = actionButton('pencil', tr`Punktpaar ${point.id} neu setzen`, () => startCapture(point.id));
        const remove = actionButton('trash-2', tr`Punktpaar ${point.id} löschen`, () => {
          points = points.filter(p => p.id !== point.id);
          pointsChanged({ keepAlignment: true });
        });
        edit.disabled = busy || !!capture; remove.disabled = busy || !!capture;
        actions.append(edit, remove); row.append(number, fitCell, errorCell, actions); ui.pointList.appendChild(row);
        if (!image) continue;
        const srcMarker = L.marker([(1-point.source.v)*image.naturalHeight, point.source.u*image.naturalWidth], { icon: markerIcon(point), interactive: !capture, draggable: !busy && !capture }).addTo(sourceMarks).bindTooltip(() => tr`Originalpunkt ${point.id}`);
        srcMarker.on('dragend', e => {
          const ll = e.target.getLatLng(); point.source = { u: Math.max(0, Math.min(1, ll.lng/image.naturalWidth)), v: Math.max(0, Math.min(1, 1-ll.lat/image.naturalHeight)) }; pointsChanged();
        });
        const target = L.marker([point.target.lat, point.target.lon], { icon: markerIcon(point), interactive: !capture, draggable: !busy && !capture }).addTo(targetMarks).bindTooltip(() => tr`Zielpunkt ${point.id}${point.fit ? '' : t(' · Kontrolle')}`);
        target.on('dragend', e => {
          const ll = e.target.getLatLng().wrap();
          point.target = { lon: ll.lng, lat: Math.max(-85.05112878, Math.min(85.05112878, ll.lat)) }; pointsChanged();
        });
        if (ui.showResiduals.checked && residual?.predicted && Math.abs(residual.predicted.lat) <= 85.05112878) {
          const ll = [residual.predicted.lat, residual.predicted.lon];
          L.marker(ll, { icon: markerIcon(point, 'predicted-marker'), interactive: false }).addTo(residualMarks);
          if (Math.abs(residual.predicted.lon-point.target.lon) <= 180) L.polyline([ll, [point.target.lat, point.target.lon]], { color: '#b0273f', weight: 2, interactive: false }).addTo(residualMarks);
        }
      }
      if (capture?.source && image) L.marker([(1-capture.source.v)*image.naturalHeight, capture.source.u*image.naturalWidth], { icon: markerIcon({ id: capture.id, fit: true }, 'pending'), interactive: false }).addTo(sourceMarks);
      if (capture?.mapSource) L.marker(capture.mapSource, { icon: markerIcon({ id: capture.id, fit: true }, 'pending'), interactive: false }).addTo(targetMarks);
      const lines = [];
      // The visible transform still gives useful individual residuals, but
      // its fit statistics no longer describe the current set of anchors.
      if (alignmentDirty) {
        evaluation = null;
        lines.push(t('Abweichungen beziehen sich auf die bisherige Anpassung.'));
      }
      if (evaluation?.fit) {
        if (geometry.water) {
          const count=geometry.water.anchors.length;
          lines.push(count ? tr`Gewässerabgleich · ${count} zusätzliche Stützpunkte` : t('Projektion per Gewässerabgleich gewählt'));
        }
        lines.push(t(currentCrs().label)+(geometry.affine ? t(' · affin') : ''));
        const lambda=tpsCorrection?.regularization;
        if (lambda==null) lines.push(t('Lokale Entzerrung aus'));
        else if (lambda<=1e-8) lines.push(t('Lokale Entzerrung passpunktgenau'));
        else if (lambda>=.1) lines.push(t('Lokale Entzerrung · starke Glättung'));
        else if (lambda>=.01) lines.push(t('Lokale Entzerrung · mittlere Glättung'));
        else if (lambda>=.001) lines.push(t('Lokale Entzerrung · leichte Glättung'));
        else lines.push(t('Lokale Entzerrung · kaum geglättet'));
        lines.push(tr`Fit (${evaluation.fit.count}): RMS ${formatDistance(evaluation.fit.rms)}
Mittel ${formatDistance(evaluation.fit.mean)} · Maximum ${formatDistance(evaluation.fit.max)}`);
      }
      if (evaluation && diagnostics) {
        if (tpsCorrection && diagnostics.globalRms!=null)
          lines.push(tr`Kreuzvalidierung (RMS) ohne → mit Entzerrung\n${diagnostics.globalRms.toFixed(2)} → ${diagnostics.rms.toFixed(2)} px`);
        else lines.push(tr`Kreuzvalidierung (RMS) · ${diagnostics.rms.toFixed(2)} px`);
        if (diagnostics.outlier) lines.push(tr`Punkt ${diagnostics.outlier} prüfen. Ungewöhnlich große Abweichung.`);
        if (diagnostics.corner>=0) lines.push([
          t('Oben links fehlen Referenzpunkte.'),t('Oben rechts fehlen Referenzpunkte.'),
          t('Unten links fehlen Referenzpunkte.'),t('Unten rechts fehlen Referenzpunkte.')
        ][diagnostics.corner]);
      }
      if (Number.isFinite(evaluation?.pixel?.rms)) lines.push(tr`RMS im Originalbild: ${evaluation.pixel.rms.toFixed(2)} px`);
      if (evaluation?.control) lines.push(tr`Kontrolle (${evaluation.control.count}): RMS ${formatDistance(evaluation.control.rms)}\nMittel ${formatDistance(evaluation.control.mean)} · Maximum ${formatDistance(evaluation.control.max)}`);
      if (image && points.length) { const warning = GeoFit.distribution(points, image.naturalWidth, image.naturalHeight); if (warning) lines.push(warning); }
      bindText(ui.metrics, () => lines.map(t).join('\n')); icons(); updateAvailability();
    }
    function setSourceVisible(visible) {
      ui.showSource.checked = visible; ui.workspace.classList.toggle('single', !visible);
      requestAnimationFrame(() => { map.invalidateSize(); sourceMap.invalidateSize(); });
    }
    function startCapture(id = nextPointId) {
      if (!image || busy) return;
      capture = { id, phase: 'source', source: null, fromOverlay: false };
      if (!overlaySourceAvailable()) setSourceVisible(true);
      updateCapture(); renderPoints();
    }
    function overlaySourceAvailable() {
      return fitted && document.getElementById('showRaster').checked && Number(els.opacity.value) > 0;
    }
    function updateCapture() {
      document.body.classList.toggle('capture-source', capture?.phase === 'source'); document.body.classList.toggle('capture-target', capture?.phase === 'target');
      document.body.classList.toggle('capture-overlay', !!capture && overlaySourceAvailable());
      bindText(ui.captureStatus, () => capture ? capture.phase === 'source' ? overlaySourceAvailable() ? tr`Punkt ${capture.id}: Ort im Originalbild oder auf der überlagerten Karte/Vorlage wählen.` : tr`Punkt ${capture.id}: Ort im Originalbild wählen.` : tr`Punkt ${capture.id}: Denselben Ort auf der Basiskarte wählen.` : '');
      overlay.redraw();
      updateAvailability();
    }
    function cancelCapture() { capture = null; updateCapture(); renderPoints(); }
    sourceMap.on('click', e => {
      if (!capture || capture.phase !== 'source' || busy) return;
      const u = e.latlng.lng/image.naturalWidth, v = 1-e.latlng.lat/image.naturalHeight;
      if (u < 0 || u > 1 || v < 0 || v > 1) { showError(t('Bitte einen Punkt innerhalb des Originalbildes wählen.')); return; }
      bindText(ui.notice, () => ''); capture.source = { u, v }; capture.phase = 'target'; updateCapture(); renderPoints();
    });
    map.on('click', e => {
      if (!capture || busy) return;
      if (capture.phase === 'source') {
        if (!overlaySourceAvailable()) return;
        if (overlay._zooming) { showError(t('Bitte warten, bis die Kartenbewegung beendet ist.')); return; }
        const frame = overlay._canvas.getBoundingClientRect();
        const point = { x: e.originalEvent.clientX - frame.left, y: e.originalEvent.clientY - frame.top };
        const source = sourceFromTriangles(point, overlay._triangles || [], image.naturalWidth, image.naturalHeight);
        if (!source) { showError(t('Bitte einen Punkt innerhalb der überlagerten Karte/Vorlage wählen.')); return; }
        capture.source = source; capture.mapSource = e.latlng; capture.fromOverlay = true; capture.phase = 'target';
        bindText(ui.notice, () => ''); updateCapture(); renderPoints();
        return;
      }
      const ll = e.latlng.wrap(); if (Math.abs(ll.lat) > 85.05112878) return;
      const existing = points.find(p => p.id === capture.id);
      const point = { id: capture.id, source: capture.source, target: { lon: ll.lng, lat: ll.lat }, fit: existing ? existing.fit : true };
      if (existing) points[points.indexOf(existing)] = point; else { points.push(point); nextPointId++; }
      const keepAlignment = fitted;
      capture = null; updateCapture(); pointsChanged({ keepAlignment });
    });
    function prepareGeometry(g,def,img,refs,smoothing,water) {
      const {naturalWidth:w,naturalHeight:h}=img;
      const predict=predictor(g,def,w,h);
      const correction=smoothing==null ? null : ThinPlateSpline.fitResiduals(water ? refs.concat(water.anchors) : refs,w,h,predict,smoothing);
      return { geometry:{...g,predict,water}, correction, center:predict(.5,.5) };
    }
    function applyGeometry(code,model,prepared,report) {
      if (model) registerModel(model);
      currentCrsIndex=candidates.findIndex(c=>c.code===code);
      geometry=prepared.geometry;
      diagnostics=report;
      tpsCorrection=prepared.correction;
      imageCenter=L.latLng(prepared.center.lat,prepared.center.lon);
      halfWidthSource=geometry.hw;
      rotation=geometry.rot*180/Math.PI;
      fitted=true;
      alignmentDirty=false;
      transformMode=tpsCorrection?'projection+tps':'projection';
    }
    function setBusy(value) {
      busy = value;
      document.querySelectorAll('#sidebar button, #sidebar select, #sidebar input').forEach(el => { el.disabled = value; });
      renderPoints(); updateAvailability();
    }
    function registerModel(model) {
      const def=ProjectionSearch.definition(model),code='CUSTOM:'+model.family;
      const entry={code,label:ProjectionSearch.names[model.family]+t(' · variabel'),def,model:structuredClone(model)};
      proj4.defs(code,def);
      const index=candidates.findIndex(c=>c.code===code);
      if(index>=0) candidates[index]=entry;
      else candidates.push(entry);
      return entry;
    }
    function analysisRaster(img) {
      const canvas=document.createElement('canvas');
      const scale=Math.min(1,3000/Math.max(img.naturalWidth,img.naturalHeight));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      const ctx=canvas.getContext('2d',{alpha:false});
      ctx.fillStyle='white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      return ctx.getImageData(0,0,canvas.width,canvas.height);
    }
    function displayFit(result) {
      const def=result.model ? ProjectionSearch.definition(result.model) : result.code;
      const prepared=prepareGeometry(result.g,def,image,points,result.smoothing,result.water);
      applyGeometry(result.code,result.model,prepared,result.diagnostics);
      bindText(ui.automationInfo,()=>result.water ? t('Gewässerabgleich aktiv') :
        prepared.correction ? t('TPS-Korrektur verwendet') : t('Projektionsmodell verwendet'));
    }
    compareFit.onclick=()=>{
      if (!comparison || busy || capture) return;
      displayFit(geometry.water ? comparison.baseline : comparison.result);
      refresh();
    };
    async function automaticFit() {
      if (busy || capture || !image || points.filter(p=>p.fit).length<3) return;
      const previous=ui.automationInfo.textContent;
      let worker;
      try {
        worker=new Worker(new URL('./geo/fit-worker.js',import.meta.url),{type:'module'});
        bindText(ui.notice,()=> '');
        const outcome=await new Promise((resolve,reject)=>{
          cancelFit=()=>reject(new Error(t('Suche abgebrochen; bisherige Ausrichtung bleibt erhalten.')));
          setBusy(true);
          worker.onerror=event=>reject(new Error(event.message || t('Anpassung fehlgeschlagen.')));
          worker.onmessage=({data})=>{
            if (data.error) reject(new Error(data.error));
            else if (data.result) resolve(data);
            else if (data.stage==='tiles') bindText(ui.automationInfo,()=>data.total ? tr`Gewässerdaten laden · ${data.index}/${data.total}` : t('Gewässerdaten laden …'));
            else if (data.stage==='match') bindText(ui.automationInfo,()=>t('Gewässerlinien abgleichen …'));
            else bindText(ui.automationInfo,()=>tr`Projektionen prüfen · ${data.index}/${data.total}`);
          };
          const types=selectedWater();
          const raster=types.length ? analysisRaster(image) : null;
          worker.postMessage({points,width:image.naturalWidth,height:image.naturalHeight,choice:ui.projectionChoice.value,tpsMode:ui.tpsMode.value,types,raster},
            raster ? [raster.data.buffer] : []);
        });
        displayFit(outcome.result);
        comparison=outcome.baseline ? outcome : null;
        if (outcome.reason) bindText(ui.notice,()=>outcome.reason==='tiles' ?
          t('Gewässerdaten nicht verfügbar. Anpassung nur mit Passpunkten.') :
          t('Keine sichere Verbesserung durch Gewässerlinien. Anpassung nur mit Passpunkten.'));
        refresh();
      } catch (error) {
        bindText(ui.automationInfo,()=>previous);
        showError(error);
      } finally {
        worker?.terminate();
        cancelFit=null;
        setBusy(false);
      }
    }

    function fitSource() { if (image) sourceMap.fitBounds([[0,0],[image.naturalHeight,image.naturalWidth]], { padding: [20,20], animate: false }); }
    function readDataUrl(file) { return new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error(t('Datei konnte nicht gelesen werden.'))); reader.readAsDataURL(file); }); }
    function decodeImage(data) { return new Promise((resolve,reject) => { const img = new Image(); img.onload = () => img.naturalWidth && img.naturalHeight ? resolve(img) : reject(new Error(t('Leeres Bild.'))); img.onerror = () => reject(new Error(t('Bild konnte nicht geladen werden.'))); img.src = data; }); }
    function installImage(img, data, name) {
      image = img; imageData = data; imageName = name;
      if (sourceLayer) sourceMap.removeLayer(sourceLayer);
      sourceLayer = L.imageOverlay(data, [[0,0],[image.naturalHeight,image.naturalWidth]], { interactive: false }).addTo(sourceMap);
      fitSource();
    }
    function saveProject() {
      if (!image || !fitted || alignmentDirty || busy || capture) return;
      const viewCenter = map.getCenter().wrap();
      const project = { format: 'pixelkarte-georeferenzierung', version: geometry.water ? 5 : 4, image: { name: imageName, data: imageData }, points, alignment: {
        water:geometry.water,
        matrix:matrixFor(geometry,image.naturalWidth), affine:!!geometry.affine, tpsMode:ui.tpsMode.value,
        choice:ui.projectionChoice.value, diagnostics, method: transformMode, code: currentCrs().code, projection: currentCrs().model, center: { lat: imageCenter.lat, lon: imageCenter.lng }, halfWidth: halfWidthSource, rotation, tpsRegularization: transformMode === 'projection+tps' ? tpsCorrection.regularization : undefined }, view: { center: { lat: Math.max(-85,Math.min(85,viewCenter.lat)), lon: viewCenter.lng }, zoom: map.getZoom(), basemap: els.basemap.value, opacity: Number(els.opacity.value), mesh: renderMesh, showSource: ui.showSource.checked, showResiduals: ui.showResiduals.checked } };
      const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = imageName.replace(/\.[^.]+$/, '') + '.georeferenzierung.json'; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    function validateProject(data) {
      const finite = Number.isFinite;
      const ll = p => p && finite(p.lat) && finite(p.lon) && Math.abs(p.lat) <= 85.05112878 && Math.abs(p.lon) <= 180;
      if (!data || data.format !== 'pixelkarte-georeferenzierung' || ![1,2,3,4,5].includes(data.version)) throw new Error(t('Unbekanntes Projektformat oder unbekannte Version.'));
      if (typeof data.image?.name !== 'string' || typeof data.image?.data !== 'string' || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\r\n]+$/.test(data.image.data)) throw new Error(t('Projekt enthält kein unterstütztes eingebettetes Bild.'));
      if (!Array.isArray(data.points)) throw new Error(t('Referenzpunktliste fehlt.'));
      const ids = new Set();
      for (const p of data.points) {
        if (!p || !Number.isSafeInteger(p.id) || p.id < 1 || ids.has(p.id) || typeof p.fit !== 'boolean' || !ll(p.target) || !p.source || !finite(p.source.u) || !finite(p.source.v) || p.source.u < 0 || p.source.u > 1 || p.source.v < 0 || p.source.v > 1) throw new Error(t('Ungültiges Referenzpunktpaar.'));
        ids.add(p.id);
      }
      const a = data.alignment, v = data.view;
      // Retired providers in saved projects use the current reference map.
      if (v && ['esriStreet', 'esriTopo'].includes(v.basemap)) v.basemap = 'reference';
      if (!a || !ll(a.center) || !finite(a.halfWidth) || a.halfWidth <= 0 || !finite(a.rotation) || Math.abs(a.rotation) > 180) throw new Error(t('Ungültige Ausrichtung.'));
      if (data.version===5 && (!validWaterFit(a.water) || (!!a.water.anchors.length !== (a.method==='projection+tps'))))
        throw new Error(t('Ungültiger Gewässerabgleich.'));
      if (data.version>=4) {
        if (!Array.isArray(a.matrix) || a.matrix.length!==4 || !a.matrix.every(finite) ||
            typeof a.affine!=='boolean' || (a.choice!=='' && !choices.some(c=>c.code===a.choice)))
          throw new Error(t('Ungültige Ausrichtung.'));
        invertMatrix(a.matrix);
        const report=a.diagnostics;
        if (a.tpsMode!==undefined && !['auto','exact','off'].includes(a.tpsMode))
          throw new Error(t('Unbekannte Transformationsmethode.'));
        if (report?.globalRms!=null && (!finite(report.globalRms) || report.globalRms<0))
          throw new Error(t('Ungültige Ausrichtung.'));
        if (report!=null && (!finite(report.rms) || report.rms<0 || ![-1,0,1,2,3].includes(report.corner) ||
            (report.outlier!=null && !ids.has(report.outlier)))) throw new Error(t('Ungültige Ausrichtung.'));
      }
      if (a.tpsRegularization!=null && (!finite(a.tpsRegularization) || a.tpsRegularization<0))
        throw new Error(t('Ungültige Ausrichtung.'));
      const method = data.version >= 3 ? a.method : 'projection';
      if (!['projection','projection+tps'].includes(method)) throw new Error(t('Unbekannte Transformationsmethode.'));
      if (method === 'projection+tps' && data.points.filter(point => point.fit).length + (data.version===5?a.water.anchors.length:0) < ThinPlateSpline.minimumPoints) throw new Error(t('Zu wenige Fit-Punkte für die gespeicherte TPS-Korrektur.'));
      if(a.projection){
        ProjectionSearch.definition(a.projection);
        if(a.code!=='CUSTOM:'+a.projection.family)throw new Error(t('Projektionscode und Parameter widersprechen sich.'));
      }else if(!fixedCodes.includes(a.code))throw new Error(t('Projektionsparameter fehlen.'));
      if (!v || !ll(v.center) || !finite(v.zoom) || v.zoom < 0 || v.zoom > 19 || !Object.hasOwn(basemaps,v.basemap) || !finite(v.opacity) || v.opacity < 0 || v.opacity > 100 || ![12,20,32,48].includes(v.mesh) || typeof v.showSource !== 'boolean' || typeof v.showResiduals !== 'boolean') throw new Error(t('Ungültige Kartenansicht.'));
      return data;
    }
    async function loadProject(file) {
      if (!file || busy) return;
      const version = ++imageLoadVersion; setBusy(true);
      try {
        const data = validateProject(JSON.parse(await file.text())), img = await decodeImage(data.image.data);
        if (version !== imageLoadVersion) return;
        const a = data.alignment, v = data.view;
        const def=a.projection ? ProjectionSearch.definition(a.projection) : a.code;
        const [cx,cy]=proj4('EPSG:4326',def,[a.center.lon,a.center.lat]);
        const g={cx,cy,hw:a.halfWidth,rot:a.rotation*Math.PI/180,
          matrix:data.version>=4?a.matrix:undefined, affine:data.version>=4 && a.affine};
        const refs=data.points.map(({id,fit,source,target})=>({id,fit,source,target}));
        const smoothing=data.version>=3 && a.method==='projection+tps' ? a.tpsRegularization??1e-8 : null;
        const water=data.version===5?a.water:undefined;
        const prepared=prepareGeometry(g,def,img,refs,smoothing,water);
        capture=null;
        installImage(img,data.image.data,data.image.name);
        points=refs;
        nextPointId=points.reduce((m,p)=>Math.max(m,p.id+1),1);
        comparison=null;
        selectWater(water?.types);
        ui.projectionChoice.value=data.version>=4?a.choice:'';
        ui.tpsMode.value=data.version>=4 ? a.tpsMode??'auto' : 'auto';
        applyGeometry(a.code,a.projection,prepared,data.version===4?a.diagnostics:null);
        renderMesh=v.mesh;
        els.opacity.value = v.opacity; bindText(els.opacityValue, () => v.opacity+' %');
        map.removeLayer(activeBasemap); els.basemap.value = v.basemap; activeBasemap = basemaps[v.basemap].addTo(map);
        map.setView([v.center.lat,v.center.lon],v.zoom, { animate: false }); ui.showResiduals.checked = v.showResiduals; setSourceVisible(v.showSource);
        updateCapture(); bindText(ui.notice, () => t('Projekt geladen.'));
        bindText(ui.automationInfo, () => transformMode === 'projection+tps' ? t('Gespeichertes Projektionsmodell mit TPS-Korrektur') : t('Gespeichertes Projektionsmodell'));
        refresh();
      } catch (err) { showError(err); }
      finally { ui.projectFile.value = ''; setBusy(false); }
    }


    els.basemap.addEventListener('change', () => {
      if (activeBasemap) map.removeLayer(activeBasemap);
      activeBasemap = basemaps[els.basemap.value].addTo(map);
      updateStatus();
    });

    els.file.addEventListener('change', async () => {
      const file = els.file.files[0]; if (!file) return;
      const version = ++imageLoadVersion; setBusy(true);
      try {
        if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error(t('Bitte PNG, JPEG, WebP oder GIF auswählen.'));
        const data = await readDataUrl(file), img = await decodeImage(data);
        if (version !== imageLoadVersion) return;
        capture = null; points = []; nextPointId = 1; installImage(img,data,file.name);
        ui.tpsMode.value='auto';
        selectWater();
        ui.projectionChoice.value=''; geometry=null; imageCenter = map.getCenter(); halfWidthSource = null; rotation = 0; currentCrsIndex = 3;
        invalidateResults(); updateCapture(); bindText(ui.notice, () => ''); refresh();
      } catch (err) { showError(err); }
      finally { els.file.value = ''; setBusy(false); }
    });

    els.opacity.addEventListener('input', () => { bindText(els.opacityValue, () => els.opacity.value + ' %'); if (capture) updateCapture(); else overlay.redraw(); });

    ui.addPoint.onclick = () => startCapture();
    ui.cancelPoint.onclick = cancelCapture;
    ui.clearPoints.onclick = () => { points = []; nextPointId = 1; capture = null; updateCapture(); pointsChanged(); };
    ui.showSource.onchange = () => setSourceVisible(ui.showSource.checked);
    closeSource.onclick = () => setSourceVisible(false);
    ui.showResiduals.onchange = renderPoints;
    ui.sourceFit.onclick = fitSource;
    document.getElementById('zoomImage').onclick = () => {
      if(!image||busy)return;
      try{
        const g=geometry,bounds=L.latLngBounds([]);
        for(let j=0;j<=10;j++)for(let i=0;i<=10;i++){
          try{const ll=uvToLatLng(i/10,j/10,g);if(Math.abs(ll.lat)<85&&Math.abs(ll.lng-imageCenter.lng)<180)bounds.extend(ll);}catch(_){}
        }
        if(bounds.isValid())map.fitBounds(bounds,{padding:[24,24],animate:false,maxZoom:16});
      }catch(err){showError(err);}
    };
    ui.fitCrs.onclick = automaticFit;
    ui.cancelSearch.onclick = () => cancelFit?.();
    ui.saveProject.onclick = saveProject;
    ui.loadProject.onclick = () => ui.projectFile.click();
    ui.projectFile.onchange = () => loadProject(ui.projectFile.files[0]);
    new ResizeObserver(() => { map.invalidateSize(); sourceMap.invalidateSize(); }).observe(ui.workspace);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && capture) { cancelCapture(); return; }
    });

    let originalRasterImage = null, originalRasterCanvas = null, originalRasterData = null;
    let georeferenceSnapshot = null;
    document.getElementById('chooseImage').onclick = () => els.file.click();
    setupWorkspace();
    document.getElementById('showRaster').onchange = () => { if (capture) updateCapture(); else overlay.redraw(); };
    document.getElementById('pixelView').onchange = () => overlay.redraw();
    createDrawingEditor({ map, sourceMap, canEnter: () => !busy && !capture,
      onCancelGeoreference() {
        if (busy || !georeferenceSnapshot) return false;
        const previous = georeferenceSnapshot;
        imageLoadVersion++;
        ({ image, imageName, imageData, points, nextPointId, fitted, alignmentDirty, transformMode, tpsCorrection,
          currentCrsIndex, rotation, renderMesh, imageCenter, halfWidthSource, geometry, diagnostics } = previous);
        ui.projectionChoice.value=previous.choice;
        ui.tpsMode.value=previous.tpsMode;
        selectWater(previous.waterTypes);
        comparison=previous.comparison;
        capture = null;
        candidates.splice(0, candidates.length, ...previous.candidates);
        for (const entry of candidates) if (entry.def) proj4.defs(entry.code, entry.def);
        if (sourceLayer) sourceMap.removeLayer(sourceLayer);
        sourceLayer = null;
        if (image) installImage(image, imageData, imageName);
        els.opacity.value = previous.opacity;
        bindText(els.opacityValue, () => previous.opacity + ' %');
        map.removeLayer(activeBasemap);
        els.basemap.value = previous.basemap;
        activeBasemap = basemaps[previous.basemap].addTo(map);
        document.getElementById('showRaster').checked = previous.showRaster;
        document.getElementById('pixelView').checked = previous.pixelView;
        ui.showResiduals.checked = previous.showResiduals;
        setSourceVisible(previous.showSource);
        map.setView(previous.center, previous.zoom, { animate: false });
        bindText(ui.automationInfo, () => previous.automationInfo);
        bindText(ui.notice, () => '');
        updateCapture(); refresh();
        return true;
      },
      getBasemapRaster: () => createBasemapRaster(map, activeBasemap),
      getOriginalRaster() {
        if (!image || !fitted) throw new Error(t('Bitte zuerst eine Karte/Vorlage einpassen.'));
        if (originalRasterImage !== image) {
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
          const context = canvas.getContext('2d', { willReadFrequently: true });
          context.drawImage(image, 0, 0);
          originalRasterData = context.getImageData(0, 0, canvas.width, canvas.height);
          originalRasterCanvas = canvas; originalRasterImage = image;
        }
        const width = image.naturalWidth, height = image.naturalHeight, g = geometry;
        const pixelToLatLng = p => uvToLatLng((p[0] + .5) / width, (p[1] + .5) / height, g);
        const forward = p => { const ll = L.CRS.EPSG3857.project(pixelToLatLng(p)); return [ll.x, ll.y]; };
        const inverse = createRasterInverse(width, height, forward);
        return { raster: originalRasterData, canvas: originalRasterCanvas, pixelToLatLng,
          latLngToPixel(ll, margin = 0) { const p = L.CRS.EPSG3857.project(ll); return inverse([p.x, p.y], margin); }
        };
      },
      onModeChange(active) {
        if (!active) georeferenceSnapshot = {
          comparison,waterTypes:selectedWater(),
          image, imageName, imageData, points: structuredClone(points), nextPointId, fitted, alignmentDirty,
          transformMode, tpsCorrection, currentCrsIndex, rotation, renderMesh, imageCenter, halfWidthSource, tpsMode:ui.tpsMode.value,
          geometry, diagnostics, choice:ui.projectionChoice.value, candidates: structuredClone(candidates), opacity: els.opacity.value, basemap: els.basemap.value,
          showRaster: document.getElementById('showRaster').checked, pixelView: document.getElementById('pixelView').checked,
          showSource: ui.showSource.checked, showResiduals: ui.showResiduals.checked,
          center: map.getCenter(), zoom: map.getZoom(), automationInfo: ui.automationInfo.textContent
        };
        else georeferenceSnapshot = null;
        for (const layer of [targetMarks, residualMarks]) {
          if (active) map.removeLayer(layer);
          else if (!map.hasLayer(layer)) layer.addTo(map);
        }
      }
    });
    localizeMapControls(map); localizeMapControls(sourceMap);
    document.addEventListener('languagechange', () => {
      basemaps.reference.setLanguage(getLanguage());
      updateStatus();
      for (const layer of Object.values(basemaps)) {
        const previous = layer.options.attribution;
        layer.options.attribution = t(previous);
        if (map.hasLayer(layer) && previous !== layer.options.attribution) {
          map.attributionControl.removeAttribution(previous);
          map.attributionControl.addAttribution(layer.options.attribution);
        }
      }
    });
    refresh(); icons();
