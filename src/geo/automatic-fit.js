import proj4 from 'proj4';
import { t, tr } from '../i18n.js';
import { GeoFit, solve, evaluate, predictor, robustScore, median } from './geo-fit.js';
import { ProjectionSearch } from './projection-search.js';
import { fixedProjections } from './projections.js';
import { ThinPlateSpline } from './thin-plate-spline.js';

const rms = values => Math.sqrt(values.reduce((s,v)=>s+v*v,0)/values.length);

function fitModel(points, spec, width, height) {
  const variable = spec.family && ProjectionSearch.search(points,spec.family,width,height,spec.affine);
  if (spec.family && !variable) return null;
  const def = variable?.def || spec.code;
  const fit = solve(points,def,width,height,spec.affine);
  if (!fit) return null;
  const crs = proj4('EPSG:4326',def);
  for (const {target} of points) {
    const [lon,lat] = crs.inverse(crs.forward([target.lon,target.lat]));
    if (!(GeoFit.distance({lon,lat},target)<=2)) return null;
  }
  const predict = predictor(fit.g,def,width,height);
  const center = predict(.5,.5);
  if (Math.abs(center.lat)>85.05112878 || Math.abs(center.lon)>180) return null;
  const result = evaluate(points,fit.g,def,width,height,predict);
  if (!Number.isFinite(result.pixel.rms) || !Number.isFinite(result.fit.rms)) return null;
  return {code:spec.code,model:variable?.model,def,g:fit.g,predict,result};
}

// Outside the convex hull all training points lie in an open half-plane
// through the omitted point. Points on an edge count as interpolation.
function insideHull({source},train) {
  const angles=train.map(({source:{u,v}})=>Math.atan2(v-source.v,u-source.u)).sort((a,b)=>a-b);
  return angles.every((a,i)=>a-(i ? angles[i-1] : angles.at(-1)-2*Math.PI)<=Math.PI+1e-10);
}

// Each fold estimates the projection angles from its own training points.
// For large projects use grouped folds to bound the number of optimisations.
function validationSets(active) {
  const count=active.length<=12 ? active.length : 6;
  return Array.from({length:count},(_,i)=>{
    const train=active.filter((_,j)=>j%count!==i);
    const test=active.filter((_,j)=>j%count===i);
    return {train,test,interior:test.map(p=>insideHull(p,train))};
  });
}

function validate(folds,width,height,smoothing) {
  const errors=[];
  for (const {train,test,fit,interior} of folds) {
    const transform=smoothing==null ? fit.predict :
      ThinPlateSpline.fitResiduals(train,width,height,fit.predict,smoothing,true).transform;
    const {rows}=evaluate(test,fit.g,fit.def,width,height,transform);
    for (const [i,{id,pixelError}] of rows.entries()) {
      if (!Number.isFinite(pixelError)) return null;
      errors.push({id,error:pixelError,inside:interior[i]});
    }
  }
  const values=errors.map(p=>p.error);
  return {errors,rms:rms(values),score:robustScore(values)};
}

function specifications(choice,n) {
  const specs=[];
  for (const {code} of fixedProjections) {
    if (!choice || choice===code) specs.push({code});
  }
  if (n>=4) for (const family of Object.keys(ProjectionSearch.names)) {
    const code='CUSTOM:'+family;
    if (!choice || choice===code) specs.push({family,code});
  }
  return specs.flatMap(spec=>{
    const variants=[{...spec,affine:false}];
    if (n >= (spec.family ? 6 : 4)) variants.push({...spec,affine:true});
    return variants;
  });
}

function diagnostics(active,cv,baseline) {
  if (!cv) return null;
  const typical=median(cv.errors.map(e=>e.error));
  const warnings=cv.errors.filter(e=>e.error>Math.max(3,typical*3)).sort((a,b)=>b.error-a.error);
  // Only warn about corners with no nearby anchor, regardless of quadrant.
  const corners=[[0,0],[1,0],[0,1],[1,1]].map(([u,v])=>
    Math.min(...active.map(p=>Math.hypot(p.source.u-u,p.source.v-v))));
  const farthest=Math.max(...corners);
  return {rms:cv.rms, globalRms:baseline?.rms, outlier:warnings[0]?.id, corner:farthest>.5 ? corners.indexOf(farthest) : -1};
}

// Small tie-break only. A map can extend beyond its nominal zone.
function zonePenalty(code,center) {
  const meridian={'EPSG:25832':9,'EPSG:32632':9,'EPSG:25833':15,'EPSG:32633':15,
    'DHDN:GK3':9,'DHDN:GK4':12}[code];
  if (!meridian) return 0;
  const halfZone=code.startsWith('DHDN:') ? 1.5 : 3;
  return center.lat<0 || Math.abs(center.lon-meridian)>halfZone ? .1 : 0;
}

// Use a common cutoff across candidates so one isolated error cannot decide
// the comparison. The displayed RMS still includes every error in full.
function predictionLoss(cv,cap) {
  let total=0, sum=0;
  for (const {error,inside} of cv.errors) {
    const weight=inside ? 1 : .25;
    total+=weight;
    sum+=weight*Math.min(error,cap)**2;
  }
  return Math.sqrt(sum/total);
}

const exact=1e-8;

function chooseCorrection(models,active,width,height,mode) {
  const best=models[0];
  if (mode==='off') return best;
  if (mode==='exact') {
    // The full surface can be valid even when deleting one point leaves
    // insufficient support. In that case do not report a global RMS as TPS.
    const {fit,folds}=best;
    const correction=ThinPlateSpline.fitResiduals(active,width,height,fit.predict,exact);
    const result=evaluate(active,fit.g,fit.def,width,height,correction.transform);
    if (!(result.pixel.max<.1)) throw new Error(t('Passpunkte lassen sich nicht genau einpassen. Bitte nahe oder doppelte Punkte prüfen.'));
    let cv=null;
    try { cv=validate(folds,width,height,exact); } catch { /* No stable validation. */ }
    return {...best,cv,smoothing:exact};
  }
  if (active.length<ThinPlateSpline.minimumPoints || best.fit.result.pixel.rms<=.5) return best;

  // Reuse the fitted folds of the shortlisted global models.
  const cap=Math.max(2,2.5*median(best.cv.errors.map(e=>e.error)));
  const baseline=predictionLoss(best.cv,cap);
  let winner=best, lowest=Infinity;
  for (const model of models) {
    const {fit,folds,penalty}=model;
    const reference=Math.min(baseline,predictionLoss(model.cv,cap));
    for (const lambda of [.1,.01,.001,.00001,exact]) {
      try {
        const cv=validate(folds,width,height,lambda);
        if (!cv) continue;
        const loss=predictionLoss(cv,cap);
        // Anchor fidelity breaks close calls but cannot justify a warp
        // without predictive evidence. Prefer smoothing for subpixel ties.
        if (loss+.1>=reference) continue;
        const correction=ThinPlateSpline.fitResiduals(active,width,height,fit.predict,lambda);
        const result=evaluate(active,fit.g,fit.def,width,height,correction.transform);
        if (!Number.isFinite(result.pixel.rms) || (lambda===exact && result.pixel.max>=.1)) continue;
        // Capping the score alone would let TPS absorb a grossly misplaced
        // anchor if the other points also contain a real smooth distortion.
        if (fit.result.rows.some((row,i)=>row.pixelError-result.rows[i].pixelError>2*cap)) continue;
        const residual=rms(result.rows.map(r=>Math.min(cap,r.pixelError)));
        const rank=loss+.15*residual+penalty;
        if (rank+.05<lowest) {
          winner={...model,cv,smoothing:lambda};
          lowest=rank;
        }
      } catch { /* Degenerate, folded or insufficiently supported surface. */ }
    }
  }
  return winner;
}

export function automaticFit({points,width,height,choice='',tpsMode='auto'}, progress=()=>{}, collect) {
  const active=points.filter(p=>p.fit);
  if (active.length<3) throw new Error(t('Mindestens drei aktive Fit-Punktpaare erforderlich.'));
  if (tpsMode==='exact' && active.length<ThinPlateSpline.minimumPoints)
    throw new Error(tr`Mindestens ${ThinPlateSpline.minimumPoints} aktive Fit-Punkte für die TPS-Korrektur erforderlich.`);
  if (choice.startsWith('CUSTOM:') && active.length<4)
    throw new Error(t('Mindestens vier Fit-Punkte für die Parametersuche erforderlich.'));
  const specs=specifications(choice,active.length);
  const sets=validationSets(active);
  const models=[];
  let fixed=null;
  for (const [index,spec] of specs.entries()) {
    progress(index+1,specs.length);
    try {
      const fit=fitModel(active,spec,width,height);
      if (!fit) continue;
      const folds=sets.map(set=>({...set,fit:fitModel(set.train,spec,width,height)}));
      if (folds.some(f=>!f.fit)) continue;
      const cv=validate(folds,width,height);
      if (!cv) continue;
      // Do not infer extra parameters from subpixel differences.
      const extra=(spec.affine?2:0)+(spec.family?ProjectionSearch.keys(spec.family).length:0);
      const penalty=extra*.08+(choice ? 0 : zonePenalty(spec.code,fit.predict(.5,.5)));
      const rank=cv.score+penalty;
      collect?.({code:fit.code,model:fit.model,g:fit.g,smoothing:null,rank,rms:fit.result.pixel.rms});
      const model={fit,folds,cv,rank,penalty,smoothing:null,global:cv};
      if (!spec.family && (!fixed || rank<fixed.rank)) fixed=model;
      models.push(model);
      models.sort((a,b)=>a.rank-b.rank);
      if (models.length>4) models.pop();
      if (rank<1e-6) break;
    } catch { /* A CRS may not cover this map or a fold may be singular. */ }
  }
  if (!models.length) throw new Error(t('Keine Projektionsvariante konnte angepasst werden.'));
  // Keep a fixed CRS in contention even if all four leaders are variable.
  if (fixed && !models.includes(fixed)) models.push(fixed);
  const {fit,cv,smoothing,global}=chooseCorrection(models,active,width,height,tpsMode);
  return {code:fit.code,model:fit.model,g:fit.g,smoothing,diagnostics:diagnostics(active,cv,smoothing==null ? null : global)};
}
