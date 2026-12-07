import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function setup() {
  const elements = new Map(), events = {}, timers = new Map(), workers = [], results = [];
  let timer = 0;
  const element = () => ({ value: '32', style: {}, setAttribute() {}, classList: { toggle() {} } });
  const el = id => { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); };
  el('magneticSource').value = 'raster';
  const layer = () => ({ addTo() { return this; }, clearLayers() {} });
  const raster = { raster: { width: 100, height: 100, data: new Uint8ClampedArray(40000).fill(255) }, pixelToLatLng: p => p, latLngToPixel: p => p };
  const context = vm.createContext({
    document: { getElementById: el, createElement: element, body: { appendChild() {} }, addEventListener() {} },
    window: { addEventListener() {} },
    L: { layerGroup: layer, polyline: layer, circleMarker: layer },
    t: s => s, tr: s => s.join(''), bindText() {}, setBusy() {}, removeSpurs: p => p,
    getAppearance: () => ({ lineWidth: 3, lineColor: '#176c65' }),
    cropSearch: (r, start, end) => ({ raster: r, start, end, offset: [0, 0] }),
    URL, cancelAnimationFrame() {}, setTimeout: fn => { timers.set(++timer, fn); return timer; }, clearTimeout: id => timers.delete(id),
    Worker: class {
      constructor() { workers.push(this); }
      terminate() { this.stopped = true; }
      postMessage(data) { this.data = data; }
      reply() { this.onmessage({ data: { result: { pixels: [this.data.start, this.data.end], bridges: 0 } } }); }
    }
  });
  const code = readFileSync(new URL('../src/drawing/magnetic.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?\n/gm, '').replaceAll('export function ', 'function ').replaceAll('import.meta.url', "'http://localhost/'");
  vm.runInContext(code, context);
  const map = { getContainer: () => ({ addEventListener: (name, fn) => events[name] = fn, classList: { toggle() {} } }), on() {},
    latLngToContainerPoint: p => ({ distanceTo: q => Math.hypot(p[0] - q.x, p[1] - q.y), x: p[0], y: p[1] }) };
  const tool = context.createMagneticTool({ map, getOriginalRaster: () => raster, onState() {}, onComplete: r => results.push(r) });
  tool.setEnabled(true); tool.click([10, 10]);
  const tick = () => { const pending = [...timers.values()]; timers.clear(); pending.forEach(fn => fn()); };
  return { tool, workers, results, events, tick };
}

test('hover coalesces movement; a click confirms its own endpoint even during a search', () => {
  const { tool, workers, results, tick } = setup();
  tool.move([20, 10]); tool.move([30, 10]); tick();
  assert.equal(workers.length, 1);
  assert.deepEqual(workers[0].data.end, [30, 10]);
  tool.move([40, 10]); tick();
  assert.equal(workers.length, 1);
  tool.click([45, 10]);
  assert.equal(workers[0].stopped, true);
  tool.move([70, 10]); tick();
  assert.equal(workers.length, 2);
  workers[0].reply();
  assert.equal(tool.canFinish, false);
  workers[1].reply();
  assert.equal(tool.canFinish, true);
  tool.finish();
  assert.deepEqual(Array.from(results[0].pixels.at(-1)), [45, 10]);
});

test('leaving the map cancels hover work but preserves a clicked section', () => {
  const { tool, workers, events, tick } = setup();
  tool.move([30, 10]); tick(); events.mouseleave();
  assert.equal(workers[0].stopped, true);
  workers[0].reply();
  assert.equal(tool.pendingSegment, false);
  tool.click([40, 10]); events.mouseleave(); workers[1].reply();
  assert.equal(tool.canFinish, true);
  tool.move([60, 10]); tick();
  tool.finish();
  assert.equal(workers[2].stopped, true);
  assert.equal(tool.hasDraft, false);
});


test('clicking the displayed preview accepts it without another search', () => {
  const { tool, workers, results, tick } = setup();
  tool.move([30, 10]); tick(); workers[0].reply();
  tool.click([30, 10]);
  assert.equal(workers.length, 1);
  assert.equal(tool.pendingSegment, false);
  tool.finish();
  assert.deepEqual(Array.from(results[0].pixels.at(-1)), [30, 10]);
});
