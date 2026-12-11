import { t } from '../i18n.js';
import numeric from 'numeric';
import { solve } from './geo-fit.js';

export const ProjectionSearch = (() => {
    const minimumPoints = 4;
    const names = { eqc: t('Längentreue Zylinderprojektion'), lcc: t('Lambert konisch'), aea: t('Albers flächentreu'), eqdc: t('Längentreue Kegelprojektion'), laea: t('Lambert azimutal'), aeqd: t('Azimutal längentreu'), stere: t('Stereografisch'), ortho: t('Orthografisch'), gnom: t('Gnomonisch'), tmerc: t('Transversale Mercatorprojektion'), robin: 'Robinson', moll: 'Mollweide', eqearth: 'Equal Earth', sinu: t('Sinusoidal'), poly: t('Polykonisch'), mill: 'Miller', eck6: 'Eckert VI', cea: 'Lambert CEA' };
    const keys = family => ['eqc','cea'].includes(family) ? ['lat_ts'] : family === 'lcc' ? ['lat_1'] : ['aea','eqdc'].includes(family) ? ['lat_1','lat_2'] : ['laea','aeqd','stere','ortho','gnom'].includes(family) ? ['lon_0','lat_0'] : ['lon_0'];
    const wrap = lon => ((lon+180)%360+360)%360-180;
    const clamp = lat => Math.max(-80,Math.min(80,lat));
    function definition(model) {
      if (!model || !Object.hasOwn(names,model.family) || !model.parameters) throw new Error(t('Unbekannte Projektionsfamilie.'));
      const p=model.parameters, required=[...new Set(['lon_0',...keys(model.family)])];
      if (Object.keys(p).some(k=>!required.includes(k)) || required.some(k=>!Number.isFinite(p[k]))) throw new Error(t('Ungültige Projektionsparameter.'));
      if (Math.abs(p.lon_0)>180 || required.some(k=>k!=='lon_0'&&Math.abs(p[k])>85)) throw new Error(t('Projektionsparameter außerhalb der Suchgrenzen.'));
      if (model.family==='eqc'&&(p.lat_ts<0||p.lat_ts>80)) throw new Error(t('Ungültiger Standardbreitenkreis.'));
      if (model.family==='lcc'&&Math.abs(p.lat_1)<.05) throw new Error(t('Lambert-Kegel degeneriert am Äquator.'));
      if (['aea','eqdc'].includes(model.family)&&Math.abs(p.lat_1+p.lat_2)<.1) throw new Error(t('Kegelparameter degeneriert.'));
      const parameters={...p};
      if (model.family==='lcc') parameters.lat_2=p.lat_1;
      if (!Object.hasOwn(parameters,'lat_0')) parameters.lat_0=0;
      return `+proj=${model.family} ${Object.entries(parameters).map(([k,v])=>`+${k}=${v}`).join(' ')} +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs`;
    }
    function seeds(family,points) {
      const fit=points.filter(p=>p.fit), lat=fit.reduce((s,p)=>s+p.target.lat,0)/fit.length;
      const sin=fit.reduce((s,p)=>s+Math.sin(p.target.lon*Math.PI/180),0),cos=fit.reduce((s,p)=>s+Math.cos(p.target.lon*Math.PI/180),0);
      const lon=wrap(Math.atan2(sin,cos)*180/Math.PI);
      let starts;
      if(['eqc','cea'].includes(family)) starts=[[10],[30],[55]];
      else if(family==='lcc') starts=[lat-20,lat,lat+20].map(v=>[Math.abs(v)<.1 ? 1 : clamp(v)]);
      else if(['aea','eqdc'].includes(family)) starts=[[clamp(lat-15),clamp(lat+15)],[clamp(lat),clamp(lat)],[clamp(lat-30),clamp(lat+30)]];
      else if(['laea','aeqd','stere','ortho','gnom'].includes(family)) starts=[[lon,clamp(lat)],[wrap(lon-20),clamp(lat-20)],[wrap(lon+20),clamp(lat+20)]];
      else starts=[[lon],[wrap(lon-25)],[wrap(lon+25)]];
      return {lon,starts};
    }
    // Solve the linear coefficients analytically at each trial. Only one
    // or two projection angles remain for the nonlinear optimisation.
    function search(points,family,width,height,affine) {
      const {lon,starts}=seeds(family,points), params=keys(family);
      let best=null;
      function loss(values) {
        const parameters={lon_0:lon};
        params.forEach((key,i)=>{parameters[key]=key==='lon_0'?wrap(values[i]*20):values[i]*20;});
        const model={family,parameters};
        try {
          const def=definition(model);
          const trial=solve(points,def,width,height,affine,false);
          if (!trial || !Number.isFinite(trial.score)) return 1e15;
          if (!best || trial.score<best.score) best={model,def,score:trial.score};
          return trial.score**2;
        } catch { return 1e15; }
      }
      for (const seed of starts) {
        const start=seed.map(v=>v/20);
        if (loss(start)>=1e15) continue;
        try { numeric.uncmin(loss,start,1e-7,undefined,55); }
        catch { /* Retain the best valid trial near projection limits. */ }
      }
      return best;
    }
    return { names, keys, definition, search, minimumPoints };
  })();
