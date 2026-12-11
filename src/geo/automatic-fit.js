import proj4 from 'proj4';
import { t } from '../i18n.js';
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

// Each fold estimates the projection angles from its own training points.
// For large projects use grouped folds to bound the number of optimisations.
function validationSets(active) {
  const count=active.length<=12 ? active.length : 6;
  return Array.from({length:count},(_,i)=>({
    train:active.filter((_,j)=>j%count!==i),
    test:active.filter((_,j)=>j%count===i)
  }));
}

function validate(folds,width,height,smoothing) {
  const errors=[];
  for (const {train,test,fit} of folds) {
    const transform=smoothing==null ? fit.predict :
      ThinPlateSpline.fitResiduals(train,width,height,fit.predict,smoothing,true).transform;
    const {rows}=evaluate(test,fit.g,fit.def,width,height,transform);
    for (const {id,pixelError} of rows) {
      if (!Number.isFinite(pixelError)) return null;
      errors.push({id,error:pixelError});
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

function diagnostics(active,cv) {
  const typical=median(cv.errors.map(e=>e.error));
  const warnings=cv.errors.filter(e=>e.error>Math.max(3,typical*3)).sort((a,b)=>b.error-a.error);
  // Only warn about corners with no nearby anchor, regardless of quadrant.
  const corners=[[0,0],[1,0],[0,1],[1,1]].map(([u,v])=>
    Math.min(...active.map(p=>Math.hypot(p.source.u-u,p.source.v-v))));
  const farthest=Math.max(...corners);
  return {rms:cv.rms, outlier:warnings[0]?.id, corner:farthest>.5 ? corners.indexOf(farthest) : -1};
}

export function automaticFit({points,width,height,choice=''}, progress=()=>{}) {
  const active=points.filter(p=>p.fit);
  if (active.length<3) throw new Error(t('Mindestens drei aktive Fit-Punktpaare erforderlich.'));
  if (choice.startsWith('CUSTOM:') && active.length<4)
    throw new Error(t('Mindestens vier Fit-Punkte für die Parametersuche erforderlich.'));
  const specs=specifications(choice,active.length);
  const sets=validationSets(active);
  let best=null;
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
      const rank=cv.score+extra*.08;
      if (!best || rank<best.rank) best={fit,folds,cv,rank};
      if (rank<1e-6) break;
    } catch { /* A CRS may not cover this map or a fold may be singular. */ }
  }
  if (!best) throw new Error(t('Keine Projektionsvariante konnte angepasst werden.'));
  const {fit,folds}=best;
  let cv=best.cv, smoothing=null;
  if (active.length>=ThinPlateSpline.minimumPoints && fit.result.pixel.rms>.5) {
    // Test smoother surfaces first. Avoid bending the image around an
    // isolated mistake or selecting a correction on its training error.
    for (const lambda of [.1,.01,.001,.00001]) {
      try {
        const trial=validate(folds,width,height,lambda);
        if (!trial || trial.score>=cv.score*.97 || trial.rms>=best.cv.rms ||
            trial.score>best.cv.score*.9 || best.cv.score-trial.score<.2) continue;
        ThinPlateSpline.fitResiduals(active,width,height,fit.predict,lambda);
        cv=trial;
        smoothing=lambda;
      } catch { /* Degenerate, folded or insufficiently supported surface. */ }
    }
  }
  return {code:fit.code,model:fit.model,g:fit.g,smoothing,diagnostics:diagnostics(active,cv)};
}
