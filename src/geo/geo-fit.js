import { t } from '../i18n.js';
import proj4 from 'proj4';


export const GeoFit = (() => {
    const radians = Math.PI / 180;
    function distance(a, b) {
      const dlat = (a.lat - b.lat) * radians, dlon = (a.lon - b.lon) * radians;
      const h = Math.sin(dlat / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(dlon / 2) ** 2;
      return 12742000 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
    }
    function xy(point, width, height) {
      return [(point.source.u - .5) * width, (.5 - point.source.v) * height];
    }
    function stats(rows) {
      if (!rows.length) return null;
      if (rows.some(r => !Number.isFinite(r.error))) return { rms: Infinity, mean: Infinity, max: Infinity, count: rows.length };
      return { rms: Math.sqrt(rows.reduce((s, r) => s + r.error ** 2, 0) / rows.length), mean: rows.reduce((s, r) => s + r.error, 0) / rows.length, max: Math.max(...rows.map(r => r.error)), count: rows.length };
    }
    function distribution(points, width, height) {
      const fit = points.filter(p => p.fit), coords = fit.map(p => xy(p, width, height));
      if (fit.length < 3) return t('Mindestens drei aktive Fit-Punktpaare erforderlich.');
      const mx = coords.reduce((s, p) => s + p[0], 0) / fit.length, my = coords.reduce((s, p) => s + p[1], 0) / fit.length;
      let xx = 0, yy = 0, cross = 0;
      coords.forEach(([x, y]) => { xx += (x - mx) ** 2; yy += (y - my) ** 2; cross += (x - mx) * (y - my); });
      const trace = xx + yy;
      if (trace / fit.length < 4) return t('Fit-Punkte liegen nahezu aufeinander.');
      if ((xx * yy - cross ** 2) / (trace ** 2) < .0025) return t('Fit-Punkte liegen fast auf einer Linie. Die Fläche ist schlecht abgesichert.');
      if (trace / fit.length / (width ** 2 + height ** 2) < .01) return t('Fit-Punkte liegen eng beieinander. Die übrige Bildfläche ist schlecht abgesichert.');
      return '';
    }
    return { distance, stats, xy, distribution };
  })();

// A maps centred, north-up image pixels to the plane of the source CRS.
// For versions 1–3 reconstruct A from the rotation and a single scale.
export function matrixFor(g, width) {
  if (g.matrix) return g.matrix;
  const scale = 2 * g.hw / width;
  const a = scale * Math.cos(g.rot), b = scale * Math.sin(g.rot);
  return [a, -b, b, a];
}

export function invertMatrix([a, b, c, d]) {
  const det = a*d - b*c;
  // Reject reflections and ill-conditioned maps, independent of CRS units.
  if (!(det > 1e-5 * (a*a + b*b + c*c + d*d))) throw new Error(t('Ungültige Ausrichtung.'));
  return [d/det, -b/det, -c/det, a/det];
}

export function predictor(g, code, width, height) {
  const crs = proj4('EPSG:4326', code);
  const [a,b,c,d] = matrixFor(g, width);
  return (u,v) => {
    const x = (u-.5)*width, y = (.5-v)*height;
    const [lon,lat] = crs.inverse([g.cx+a*x+b*y, g.cy+c*x+d*y]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat)>90)
      throw new Error(t('Ungültige Rücktransformation'));
    return {lon,lat};
  };
}

export function pixelDistance(crs, inverse, predicted, target) {
  const [x,y] = crs.forward([predicted.lon,predicted.lat]);
  const [X,Y] = crs.forward([target.lon,target.lat]);
  const [a,b,c,d] = inverse;
  return Math.hypot(a*(x-X)+b*(y-Y), c*(x-X)+d*(y-Y));
}

export function evaluate(points, g, code, width, height, transform) {
  const project = transform || predictor(g,code,width,height);
  const inverse = invertMatrix(matrixFor(g,width)), crs = proj4('EPSG:4326',code);
  const rows = points.map(({source,target,id,fit}) => {
    try {
      const predicted = project(source.u,source.v);
      const pixelError = pixelDistance(crs,inverse,predicted,target);
      return {id,fit,predicted,pixelError,error: GeoFit.distance(predicted,target)};
    } catch { return {id,fit,predicted:null,error:Infinity,pixelError:Infinity}; }
  });
  const active = rows.filter(r=>r.fit);
  return { rows, fit: GeoFit.stats(active), control: GeoFit.stats(rows.filter(r=>!r.fit)),
    pixel: GeoFit.stats(active.map(r=>({error:r.pixelError}))) };
}

export function median(values) {
  const sorted = [...values].sort((a,b)=>a-b), mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}

// Regress pixels on projected coordinates. This gives a common loss for
// geographic degrees, metres and arbitrary projections, even with shear.
function regress(samples, weights, affine) {
  let total=0, X=0, Y=0, x=0, y=0;
  samples.forEach((p,i)=>{
    const w=weights[i];
    total+=w; X+=w*p.X; Y+=w*p.Y; x+=w*p.x; y+=w*p.y;
  });
  X/=total; Y/=total; x/=total; y/=total;
  let xx=0, yy=0, xy=0, ux=0, uy=0, vx=0, vy=0;
  samples.forEach((p,i)=>{
    const w=weights[i], dx=p.X-X, dy=p.Y-Y;
    xx+=w*dx*dx; yy+=w*dy*dy; xy+=w*dx*dy;
    ux+=w*dx*(p.x-x); uy+=w*dy*(p.x-x);
    vx+=w*dx*(p.y-y); vy+=w*dy*(p.y-y);
  });
  const energy=xx+yy, det=xx*yy-xy*xy;
  if (!(energy>0) || (affine && det < 1e-6*energy**2)) return null;
  const inverse = affine
    ? [(ux*yy-uy*xy)/det,(uy*xx-ux*xy)/det,(vx*yy-vy*xy)/det,(vy*xx-vx*xy)/det]
    : [(ux+vy)/energy,(uy-vx)/energy,(vx-uy)/energy,(ux+vy)/energy];
  let matrix;
  try { matrix=invertMatrix(inverse); } catch { return null; }
  const [a,b,c,d]=inverse;
  const errors=samples.map(p=>Math.hypot(a*(p.X-X)+b*(p.Y-Y)+x-p.x,c*(p.X-X)+d*(p.Y-Y)+y-p.y));
  const cx=X-matrix[0]*x-matrix[1]*y, cy=Y-matrix[2]*x-matrix[3]*y;
  return {matrix,cx,cy,errors};
}

// Huber loss is quadratic for small errors and linear for large ones.
export function robustScore(errors) {
  const cutoff=Math.max(2, 2.5*median(errors));
  return Math.sqrt(errors.reduce((sum,e)=>sum+(e<=cutoff ? e*e : cutoff*(2*e-cutoff)),0)/errors.length);
}

export function solve(points, code, width, height, affine=false, robust=true) {
  const crs=proj4('EPSG:4326',code);
  const samples=points.map(p=>{
    const [x,y]=GeoFit.xy(p,width,height);
    const [X,Y]=crs.forward([p.target.lon,p.target.lat]);
    if (!Number.isFinite(X)||!Number.isFinite(Y)) throw new Error(t('Zielpunkt nicht projizierbar.'));
    return {x,y,X,Y};
  });
  const weights=samples.map(()=>1);
  let fit=regress(samples,weights,affine);
  if (!fit) return null;
  if (robust && samples.length >= (affine ? 5 : 4)) {
    // A bad corner point can have high leverage but a small residual.
    // Seed reweighting from a single deletion if it improves the consensus.
    if (samples.length<=40 && Math.max(...fit.errors)>2) {
      let best=robustScore(fit.errors);
      for (let i=0;i<samples.length;i++) {
        weights[i]=0;
        const trial=regress(samples,weights,affine);
        weights[i]=1;
        if (trial && robustScore(trial.errors)<best) {
          fit=trial;
          best=robustScore(fit.errors);
        }
      }
    }
    for (let pass=0;pass<6;pass++) {
      const cutoff=Math.max(1.5, 2.5*median(fit.errors));
      const next=fit.errors.map(e=>e<=cutoff ? 1 : (cutoff/e)**2);
      const updated=regress(samples,next,affine);
      if (!updated) break;
      fit=updated;
      if (next.every(w=>w===1)) break;
    }
  }
  const {matrix,cx,cy,errors}=fit;
  const scale=Math.hypot(matrix[0],matrix[2]);
  const g={matrix,cx,cy,hw:scale*width/2,hh:scale*height/2,rot:Math.atan2(matrix[2],matrix[0]),affine};
  return {g,score:robustScore(errors)};
}
