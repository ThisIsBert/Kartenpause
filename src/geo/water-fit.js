import proj4 from 'proj4';
import { evaluate, invertMatrix, predictor } from './geo-fit.js';
import { ProjectionSearch } from './projection-search.js';
import { ThinPlateSpline } from './thin-plate-spline.js';

const definition=r=>r.model?ProjectionSearch.definition(r.model):r.code;
const limit=96;

// Ocean polygons in vector tiles have water on the right, including
// around islands. Learn a dominant colour on the offshore side and
// require it to separate water from land before using it as a mask.
function oceanMask({width:w,height:h,data},positions){
  const colors=new Map(), pairs=[];
  const pixel=(x,y)=>x>=0&&x<w&&y>=0&&y<h ? Math.floor(x)+w*Math.floor(y) : -1;
  for(const {x,y,nx,ny,sample} of positions){
    if(sample.type!=='coast'||sample.held)continue;
    for(const f of [.008,.016]){
      const d=Math.max(4,Math.max(w,h)*f);
      const sea=pixel(x+nx*d,y+ny*d),land=pixel(x-nx*d,y-ny*d);
      if(sea<0||land<0)continue;
      pairs.push([sea,land]);
      const i=sea*4;
      const key=(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4);
      if(!colors.has(key))colors.set(key,[]);
      colors.get(key).push(i);
    }
  }
  if(pairs.length<40)return null;
  const mode=[...colors.values()].sort((a,b)=>b.length-a.length)[0];
  if(mode.length<pairs.length*.3)return null;
  const [r,g,b]=[0,1,2].map(c=>mode.reduce((s,i)=>s+data[i+c],0)/mode.length);
  // Ignore tiny JPEG variations and saturate the response at 15 grey levels.
  const landScore=i=>{
    const distance=(Math.abs(data[i]-r)+Math.abs(data[i+1]-g)+Math.abs(data[i+2]-b))/3;
    return Math.max(0,Math.min(1,(distance-3)/12));
  };
  if(pairs.reduce((s,[sea,land])=>s+landScore(4*land)-landScore(4*sea),0)<.18*pairs.length)return null;
  const land=new Float32Array(w*h);
  for(let i=0;i<land.length;i++)land[i]=landScore(4*i);
  return land;
}

// Work in a bounded copy of the raster. All stored coordinates refer to the
// original image. Rivers are narrow strokes, shores are colour transitions.
function responses({width:w,height:h,data},land){
  const light=new Float32Array(w*h), blue=new Float32Array(w*h);
  for(let i=0;i<light.length;i++){
    const r=data[i*4],g=data[i*4+1],b=data[i*4+2];
    light[i]=.299*r+.587*g+.114*b;
    blue[i]=Math.max(0,Math.min(b-r,2*(b-g)));
  }
  function at(channel,x,y){
    x-=.5;y-=.5;
    const i=Math.floor(x),j=Math.floor(y),p=i+w*j,u=x-i,v=y-j;
    return (channel[p]*(1-u)+channel[p+1]*u)*(1-v)+(channel[p+w]*(1-u)+channel[p+w+1]*u)*v;
  }
  const stride=Math.max(2.5,Math.max(w,h)/580);
  return (x,y,nx,ny,type)=>{
    const dx=stride*nx,dy=stride*ny;
    if(x<stride+1||y<stride+1||x>w-stride-1||y>h-stride-1)return 0;
    // Reward a continuous transition from land to water at three scales.
    // A dark label surrounded by sea has little directional contrast.
    if(type==='coast'&&land){
      if(x<2*stride+1||y<2*stride+1||x>w-2*stride-1||y>h-2*stride-1)return 0;
      const diff=k=>at(land,x-dx*k,y-dy*k)-at(land,x+dx*k,y+dy*k);
      return Math.max(0,.35*diff(.4)+.4*diff(1)+.25*diff(2));
    }
    const a=at(light,x-dx,y-dy),b=at(light,x+dx,y+dy);
    const c=at(blue,x-dx,y-dy),d=at(blue,x+dx,y+dy);
    const ink=(a+b)/2-at(light,x,y);
    if(type==='river'){
      const color=at(blue,x,y)-(c+d)/2;
      return Math.min(1,Math.max(0,ink/90,color/60));
    }
    const edge=Math.abs(c-d)+.55*Math.abs(a-b);
    return Math.min(1,Math.max(0,edge/95,ink/90));
  };
}

// Invert the projected affine part exactly. For a corrected model solve
// the small remaining displacement iteratively, rejecting divergent points.
function locate(r,points,{width,height,raster}){
  const def=definition(r),{g}=r,proj=proj4('EPSG:4326',def);
  const [a,b,c,d]=invertMatrix(g.matrix);
  const w=raster.width,h=raster.height;
  const raw=pair=>{
    const [X,Y]=proj.forward(pair),x=X-g.cx,y=Y-g.cy;
    return [w*(.5+(a*x+b*y)/width),h*(.5-(c*x+d*y)/height)];
  };
  const transform=r.smoothing==null?null:ThinPlateSpline.fitResiduals(points,width,height,
    predictor(g,def,width,height),r.smoothing).transform;
  function pixel(sample){
    const [x,y]=raw(sample.position);
    if(!(x>-.08*w&&y>-.08*h&&x<1.08*w&&y<1.08*h))return null;
    let u=x,v=y;
    if(transform){
      for(let j=0;j<12;j++){
        const ll=transform(u/w,v/h),[px,py]=raw([ll.lon,ll.lat]);
        u+=x-px;v+=y-py;
        if(Math.hypot(x-px,y-py)<.1)break;
        if(j===11)return null;
      }
    }
    const [x1,y1]=raw(sample.before),[x2,y2]=raw(sample.after);
    const l=Math.hypot(x1-x2,y1-y2);
    if(!(l>.01&&u>=0&&v>=0&&u<w&&v<h))return null;
    return {x:u,y:v,nx:(y1-y2)/l,ny:(x2-x1)/l,sample};
  }
  return {pixel,transform};
}

function project(samples,projection){
  const list=[];
  for(const sample of samples){
    try{
      const p=projection.pixel(sample);
      if(p)list.push(p);
    }catch{ /* Outside the area of use. */ }
  }
  return list;
}

// Compare to parallel, displaced lines as a local null model. A busy patch
// of text alone must not count as a good registration.
function score(list,response,size,total){
  let sum=0,background=0,hits=0;
  const shift=Math.max(7,size*.011);
  for(const {x,y,nx,ny,sample:{type}} of list){
    const value=response(x,y,nx,ny,type);
    sum+=value;
    if(value>.2)hits++;
    for(const k of [-shift,shift])background+=.5*response(x+k*nx,y+k*ny,nx,ny,type);
  }
  return {value:(sum-.45*background)/total,signal:(sum-background)/total,hits};
}

function findAnchors(list,active,response,raster,land){
  const {width:w,height:h}=raster,size=Math.max(w,h);
  const radius=Math.max(5,Math.min(50,size*.016));
  const candidates=[];
  // A match must continue along the projected curve on either side.
  for(let i=2;i<list.length-2;i++){
    const p=list[i],{x,y,nx,ny,sample}=p;
    // Stronger evidence on both sides allows closer spacing along the coast.
    const directional=land && sample.type==='coast';
    const gap=Math.max(14,size*(directional ? .018 : .031));
    const neighbors=list.slice(i-2,i+3);
    if(neighbors.some(q=>q.sample.type!==sample.type||Math.hypot(x-q.x,y-q.y)>gap))continue;
    let best=directional ? .45 : .27,offset=null;
    for(let k=-Math.round(radius);k<=radius;k++){
      const dx=k*nx,dy=k*ny;
      const center=response(x+dx,y+dy,nx,ny,sample.type);
      if(center<.24)continue;
      let sum=0;
      for(const q of neighbors)sum+=response(q.x+dx,q.y+dy,q.nx,q.ny,sample.type);
      const quality=(sum/5)/(1+.65*(k/radius)**2);
      if(quality>best){best=quality;offset=k;}
    }
    if(offset===null)continue;
    const [lon,lat]=sample.position;
    candidates.push({quality:best,gap,source:{u:(x+offset*nx)/w,v:(y+offset*ny)/h},target:{lon,lat}});
  }
  const anchors=[];
  for(const {source,target,gap} of candidates.sort((a,b)=>b.quality-a.quality)){
    const close=p=>Math.hypot((source.u-p.source.u)*w,(source.v-p.source.v)*h)<gap;
    if(active.some(close)||anchors.some(close))continue;
    anchors.push({source,target,fit:true});
    if(anchors.length===limit)break;
  }
  return anchors;
}

export function validWaterFit(water){
  return water && Array.isArray(water.types) && water.types.length>0 && water.types.length<=3 &&
    water.types.every(k=>['river','coast','lake'].includes(k)) &&
    Array.isArray(water.anchors) && water.anchors.length<=limit && water.anchors.every(p=>
      p?.fit===true && [p.source?.u,p.source?.v].every(v=>Number.isFinite(v)&&v>=0&&v<=1) &&
      Number.isFinite(p.target?.lon)&&Math.abs(p.target.lon)<=180 &&
      Number.isFinite(p.target?.lat)&&Math.abs(p.target.lat)<=85.05112878);
}

export function waterFit(options,baseline,models,samples){
  const {points,width,height,raster,types,tpsMode}=options;
  const active=points.filter(p=>p.fit),size=Math.max(raster.width,raster.height);
  const original=locate(baseline,active,options);
  const visible=project(samples,original);
  const train=visible.filter(p=>!p.sample.held).map(p=>p.sample);
  const test=visible.filter(p=>p.sample.held).map(p=>p.sample);
  if(train.length<36||test.length<12)return null;
  const land=types.includes('coast') ? oceanMask(raster,visible) : null;
  const response=responses(raster,land);
  const assess=(projection,set)=>score(project(set,projection),response,size,set.length);
  const initial=assess(original,test);
  const reference=models.find(m=>m.code===baseline.code&&m.g.affine===baseline.g.affine);
  const shortlist=[];
  for(const model of models){
    if(model.rms>Math.max(3,reference.rms*1.9)||model.rank>reference.rank*2+1)continue;
    const projection=locate(model,active,options);
    const value=assess(projection,train).value;
    shortlist.push({model,value});
  }
  const best=shortlist.sort((a,b)=>b.value-a.value)[0]?.model;
  const attempts=[];
  for(const model of new Set([reference,best])){
    if(!model)continue;
    const {code,g,model:params}=model;
    const plain={code,g,model:params,smoothing:null};
    if(tpsMode!=='exact'&&model!==reference)attempts.push({...plain,anchors:[]});
    if(tpsMode==='off')continue;
    let seed=plain;
    if(model===reference&&baseline.smoothing!=null){
      seed={...plain,smoothing:Math.max(.01,baseline.smoothing)};
    }
    try{
      const positions=project(train,locate(seed,active,options));
      const anchors=findAnchors(positions,active,response,raster,land);
      if(anchors.length<5)continue;
      for(const smoothing of tpsMode==='exact'?[1e-8]:[.01,.001]){
        attempts.push({...plain,anchors,smoothing});
      }
    }catch{ /* Insufficient support for a smooth seed. */ }
  }
  let winner=null,high=initial.value;
  for(const {anchors,...r} of attempts){
    try{
      const projection=locate(r,[...active,...anchors],options);
      const result=evaluate(active,r.g,definition(r),width,height,projection.transform);
      if(!(result.pixel.rms<=Math.max(3,reference.rms*1.9)))continue;
      if(tpsMode==='exact'&&result.pixel.max>=.1)continue;
      const validation=assess(projection,test);
      if(validation.hits<6||validation.signal<.02||validation.value<=high+.002)continue;
      if(validation.value<initial.value+Math.max(.008,initial.value*.04))continue;
      high=validation.value;
      winner={...r,diagnostics:null,water:{types,anchors}};
    }catch{ /* Discard an unstable correction and keep the original fit. */ }
  }
  return winner;
}
