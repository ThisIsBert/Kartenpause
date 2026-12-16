import test from 'node:test';
import assert from 'node:assert/strict';
import { automaticFit } from '../src/geo/automatic-fit.js';
import { predictor } from '../src/geo/geo-fit.js';
import { ThinPlateSpline } from '../src/geo/thin-plate-spline.js';
import { waterFit, validWaterFit } from '../src/geo/water-fit.js';
import { tileLines, sampleLines, lineTilePlan } from '../src/geo/water-lines.js';

function island(type='coast') {
  const size=512, span=.02;
  const ll=(x,y)=>[(x/size-.5)*span*360,Math.atan(Math.sinh((.5-y/size)*span*2*Math.PI))*180/Math.PI];
  const points=[.06,.5,.94].flatMap(u=>[.06,.5,.94].map(v=>{
    const [lon,lat]=ll(u*size,v*size);
    return {source:{u,v},target:{lon,lat},fit:true};
  }));
  points.forEach((p,i)=>p.id=i+1);
  const line=[];
  for(let i=0;i<=200;i++){
    const a=2*Math.PI*i/200;
    line.push([.5+span*.3*Math.cos(a),.5+span*.3*Math.sin(a)]);
  }
  const samples=sampleLines([{type,line}],span,size);
  const data=new Uint8ClampedArray(size*size*4);
  for(let x=0;x<size;x++)for(let y=0;y<size;y++){
    const distance=Math.hypot(x+.5-261,y+.5-256)-.3*size;
    const wet=type==='river'?Math.abs(distance)<1.4:distance>0;
    data.set(wet?[18,95,199,255]:[235,209,127,255],4*(y*size+x));
  }
  const options={width:size,height:size,raster:{width:size,height:size,data},points,types:[type],choice:'EPSG:3857'};
  const fits=[];
  const base=automaticFit(options,()=>{},r=>fits.push(r));
  return {options,base,fits,samples};
}

for(const type of ['coast','lake','river'])test(type+' lines correct an offset without consuming control points',()=>{
  const {options,base,fits,samples}=island(type);
  const before=structuredClone(options.points);
  const fit=waterFit(options,base,fits,samples);
  assert.ok(validWaterFit(fit?.water));
  assert.ok(fit.water.anchors.length>=5);
  assert.deepEqual(options.points,before);
  const basePredict=predictor(fit.g,fit.code,512,512);
  const corrected=ThinPlateSpline.fitResiduals([...before,...fit.water.anchors],512,512,basePredict,fit.smoothing).transform;
  const x=.8+5/512;
  assert.ok(Math.abs(corrected(x,.5).lon-basePredict(.8,.5).lon)<.04);
  options.points.push({fit:false,id:10,source:{u:.8,v:.5},target:{lon:40,lat:60}});
  assert.deepEqual(waterFit(options,base,fits,samples),fit);
});

test('pale shaded relief and white ocean are separable even without a blue or dark stroke',()=>{
  const {options,base,fits,samples}=island();
  // The exterior of the island is on the right in downward image coordinates.
  const coast=samples.reverse().map(p=>({...p,before:p.after,after:p.before}));
  const {width,height,data}=options.raster;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(y*width+x);
    const shade=data[i]===18 ? 254 : 237+Math.round(4*Math.sin(y*.08)+3*Math.cos(x*.17));
    data.fill(shade,i,i+3);
  }
  const fit=waterFit(options,base,fits,coast);
  assert.ok(validWaterFit(fit?.water));
  const predict=predictor(fit.g,fit.code,width,height);
  const corrected=ThinPlateSpline.fitResiduals([...options.points,...fit.water.anchors],width,height,predict,fit.smoothing).transform;
  const east=.8+5/width;
  assert.ok(Math.abs(corrected(east,.5).lon-predict(.8,.5).lon)<.035);
  assert.equal(waterFit({...options,types:['lake']},base,fits,coast.map(p=>({...p,type:'lake'}))),null);
});

test('unsupported evidence and disabled correction leave the manual solution intact',()=>{
  const {options,base,fits,samples}=island();
  assert.equal(waterFit({...options,tpsMode:'off'},base,fits,samples),null);
  assert.equal(waterFit(options,base,fits,[]),null);
  options.raster.data.fill(255);
  assert.equal(waterFit(options,base,fits,samples),null);
  assert.equal(validWaterFit({types:['coast'],anchors:[{fit:true}]}),false);
  assert.equal(validWaterFit({types:['river'],anchors:Array(97).fill(options.points[0])}),false);
});

test('tile selection rejects artificial closure, tunnels and unselected water types',()=>{
  const path=[[0,0],[512,0],[512,1024],[0,1024],[0,0]].map(([x,y])=>({x,y}));
  const layers={water:{length:3,feature:i=>({type:3,extent:1024,
    properties:{class:i===1?'lake':'ocean',brunnel:i===2?'tunnel':null},loadGeometry:()=>[path]})}};
  const tile={x:0,y:0,z:0};
  assert.deepEqual(tileLines(layers,tile,['coast']),[{type:'coast',line:[[.5,0],[.5,1]]}]);
  assert.equal(tileLines(layers,tile,['lake']).length,1);
  assert.equal(tileLines(layers,tile,['river']).length,0);
  const plan=lineTilePlan((u,v)=>({lon:8+4*u,lat:50-3*v}),2048,{minzoom:0,maxzoom:14});
  assert.ok(plan.tiles.length>=4&&plan.tiles.length<=49);
});
