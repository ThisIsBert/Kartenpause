import test from 'node:test';
import assert from 'node:assert/strict';
import proj4 from 'proj4';
import { automaticFit } from '../src/geo/automatic-fit.js';
import { evaluate, predictor, invertMatrix, matrixFor } from '../src/geo/geo-fit.js';
import { adaptiveMesh } from '../src/geo/adaptive-mesh.js';
import { sourceFromTriangles } from '../src/geo/reference-capture.js';
import { fixedProjections } from '../src/geo/projections.js';
import { ThinPlateSpline } from '../src/geo/thin-plate-spline.js';

const width=2000, height=1500;
function mapPoints(stretch=1,shear=0,coords=[.1,.5,.9],code='EPSG:3857') {
  const crs=proj4('EPSG:4326',code);
  const [cx,cy]=crs.forward([9,49]);
  return coords.flatMap((u,i)=>coords.map((v,j)=>{
    const x=(u-.5)*width, y=(.5-v)*height;
    const [lon,lat]=crs.inverse([cx+1500*(x/stretch+shear*y),cy+1500*y]);
    return {id:1+i*coords.length+j,fit:true,source:{u,v},target:{lon,lat}};
  }));
}
const fit=(points,choice='')=>automaticFit({points,width,height,choice});

test('automatic search recovers Web Mercator after a 2% horizontal stretch',()=>{
  const result=fit(mapPoints(1.02));
  assert.equal(result.code,'EPSG:3857');
  assert.equal(result.g.affine,true);
  assert.equal(result.smoothing,null);
  assert.ok(result.diagnostics.rms<1e-6);
  const grid=Array.from({length:20},(_,i)=>(i+.5)/20);
  assert.ok(evaluate(mapPoints(1.02,0,grid),result.g,result.code,width,height).pixel.max<1e-6);
});

test('uniform scale is preferred, while stretch and shear use six parameters',()=>{
  assert.equal(fit(mapPoints(),'EPSG:3857').g.affine,false);
  const points=mapPoints(1.035,-.08);
  const result=fit(points,'EPSG:3857');
  assert.equal(result.g.affine,true);
  assert.ok(result.diagnostics.rms<1e-6);
  const check=mapPoints()[0];
  check.id=100;
  check.fit=false;
  check.target.lat+=10;
  assert.deepEqual(fit([...points,check],'EPSG:3857'),result);
});

test('bad corner is flagged and cannot drag the other points into a warp',()=>{
  const points=mapPoints(1.02);
  points[0].source.u+=.05;
  const r=fit(points,'EPSG:3857');
  assert.equal(r.diagnostics.outlier,1);
  assert.equal(r.smoothing,null);
  assert.ok(r.diagnostics.rms>30);
  assert.ok(evaluate(points.slice(1),r.g,r.code,width,height).pixel.max<.05);
});

test('sparse support, minimum counts, degenerate transforms and legacy rotation',()=>{
  const points=mapPoints();
  assert.equal(fit(points.slice(0,3).concat(points[3]),'EPSG:3857').diagnostics.corner,3);
  assert.throws(()=>fit(points.slice(0,2)));
  assert.throws(()=>fit(points.slice(0,3),'CUSTOM:aea'));
  assert.throws(()=>invertMatrix([1,1,1,1]));
  assert.throws(()=>invertMatrix([1,0,0,-1]));
  const g={cx:9,cy:50,hw:10,rot:Math.PI/2};
  assert.ok(Math.abs(matrixFor(g,width)[1]+.01)<1e-12);
  assert.deepEqual(predictor(g,'EPSG:4326',width,height)(.75,.5),{lon:9,lat:55});
});

test('new fixed projections are available for known templates',()=>{
  for (const code of ['WORLD:MILL','WORLD:ECK6','WORLD:CEA','WORLD:PETERS']) {
    assert.ok(fixedProjections.some(p=>p.code===code));
    const r=fit(mapPoints(1,0,[.1,.5,.9],code),code);
    assert.equal(r.code,code);
    assert.ok(r.diagnostics.rms<.01);
  }
});

function warpedGrid(coords) {
  const points=mapPoints(1,0,coords);
  for (const {source,target} of points) {
    target.lon+=Math.sin(Math.PI*source.u)*Math.sin(Math.PI*source.v);
  }
  return points;
}

function localFit(points,tpsMode) {
  const r=automaticFit({points,width,height,choice:'EPSG:3857',tpsMode});
  const base=predictor(r.g,r.code,width,height);
  const transform=r.smoothing==null ? base :
    ThinPlateSpline.fitResiduals(points,width,height,base,r.smoothing).transform;
  return {...r,...evaluate(points,r.g,r.code,width,height,transform)};
}

test('smooth distortion improves on independent points, exact mode interpolates and off stays global',()=>{
  const anchors=warpedGrid([.08,.36,.64,.92]);
  const checks=warpedGrid([.22,.5,.78]).map(p=>({...p,fit:false,id:p.id+100}));
  const points=[...anchors,...checks];
  const off=localFit(points,'off'), auto=localFit(points,'auto'), exact=localFit(points,'exact');
  assert.equal(off.smoothing,null);
  assert.equal(exact.smoothing,1e-8);
  assert.ok(exact.pixel.max<.001);
  assert.ok(auto.smoothing>0);
  assert.ok(auto.diagnostics.rms<auto.diagnostics.globalRms);
  assert.ok(auto.control.rms<off.control.rms*.5);
  assert.equal(auto.smoothing,localFit(anchors,'auto').smoothing);
});

test('a grossly wrong corner cannot be absorbed even on a smoothly warped grid',()=>{
  const points=warpedGrid([.08,.36,.64,.92]);
  points[0].target.lon+=4;
  const r=localFit(points,'auto');
  assert.equal(r.diagnostics.outlier,1);
  assert.equal(r.smoothing,null);
});

test('forced interpolation still checks count, contradictory points and folds',()=>{
  const points=mapPoints();
  assert.throws(()=>localFit(points.slice(0,5),'exact'),/Mindestens 6/);
  assert.equal(localFit(points,'exact').smoothing,1e-8);
  const duplicate={...points[4],id:10,target:points[5].target};
  assert.throws(()=>localFit([...points,duplicate],'exact'),/einpassen|stabil|umklappen/);
  points[4].target.lon+=20;
  assert.throws(()=>localFit(points,'exact'),/umklappen|zusammengefaltete/);
  assert.equal(localFit(points,'auto').smoothing,null);
});

test('adaptive mesh subdivides curved regions and keeps picking accurate',()=>{
  const size={x:1200,y:900};
  const linear=(u,v)=>({x:u*1000,y:v*600,lon:20*u});
  const warped=(u,v)=>({...linear(u,v),y:v*600+240*u*u});
  const base=adaptiveMesh(linear,width,height,size,4);
  const {triangles,limited}=adaptiveMesh(warped,width,height,size,4);
  assert.equal(base.triangles.length,32);
  assert.ok(triangles.length>32);
  assert.equal(limited,false);
  for (const [a,,c] of triangles) {
    const mid=warped((a.sx+c.sx)/2/width,(a.sy+c.sy)/2/height);
    assert.ok(Math.abs(mid.y-(a.y+c.y)/2)<=.35);
  }
  const picked=sourceFromTriangles(warped(.47,.35),triangles,width,height);
  assert.ok(Math.abs(picked.u-.47)<1e-9);
  assert.ok(Math.abs(picked.v-.35)*600<=.35);
});
