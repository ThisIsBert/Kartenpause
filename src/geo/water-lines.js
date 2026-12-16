import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { fetchWaterTiles } from '../drawing/water-data.js';

// Use the footprint of the fitted picture, independent of the visible map.
// Coordinates below are fractions of a Web Mercator world.
export function lineTilePlan(predict, size, {minzoom,maxzoom}) {
  const x=[], y=[];
  for(let i=0;i<=4;i++) for(let j=0;j<=4;j++){
    const {lon,lat}=predict(i/4,j/4);
    x.push((lon+180)/360);
    y.push(.5-Math.asinh(Math.tan(lat*Math.PI/180))/(2*Math.PI));
  }
  const left=Math.min(...x), top=Math.min(...y), right=Math.max(...x), bottom=Math.max(...y);
  const span=Math.max(right-left,bottom-top);
  if(!(span>0 && span<=1) || left<0 || right>1 || top<0 || bottom>1) throw Error('Unsupported extent');
  const z=Math.max(minzoom,Math.min(maxzoom,Math.round(Math.log2(4/span))));
  const n=2**z, tiles=[];
  for(let i=Math.floor(left*n);i<=Math.min(n-1,Math.floor(right*n));i++){
    for(let j=Math.floor(top*n);j<=Math.min(n-1,Math.floor(bottom*n));j++){
      if(tiles.length>=49) throw Error('Tile limit');
      tiles.push({z,x:i,y:j});
    }
  }
  return {z,tiles,span};
}

// Split at the tile boundary and discard artificial polygon closing edges.
// Do not join across gaps or between separate parts of the same feature.
export function tileLines(layers, tile, types) {
  const lines=[];
  for(const key of ['waterway','water']){
    const layer=layers[key];
    for(let i=0;i<(layer?.length??0);i++){
      const f=layer.feature(i), p=f.properties;
      if(p.brunnel==='tunnel') continue;
      const type=key==='waterway' && f.type===2 && p.class==='river' ? 'river'
        : f.type===3 && p.class==='ocean' ? 'coast'
        : f.type===3 && ['lake','reservoir'].includes(p.class) ? 'lake' : null;
      if(!types.includes(type)) continue;
      const extent=f.extent, n=2**tile.z;
      const convert=({x,y})=>[(tile.x+x/extent)/n,(tile.y+y/extent)/n];
      for(const path of f.loadGeometry()){
        let line=null;
        for(let j=1;j<path.length;j++){
          const a=path[j-1], b=path[j];
          const clipped=['x','y'].some(k=>{
            const mid=(a[k]+b[k])/2;
            return mid<0 || mid>=extent || (type!=='river' && a[k]===b[k] && mid===0);
          });
          if(clipped){line=null;continue;}
          if(!line){
            line=[convert(a)];
            lines.push({type,line});
          }
          line.push(convert(b));
        }
      }
    }
  }
  return lines;
}

function geographic([x,y]){
  return [x*360-180,Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI];
}

// Arc-length samples with a local tangent spanning several image pixels.
// Keep adjacent samples in the same validation block.
export function sampleLines(lines,span,size){
  const step=span/Math.min(700,size/2);
  const samples=[];
  for(const {type,line} of lines){
    const pts=[];
    let next=0;
    for(let i=1;i<line.length;i++){
      const [x,y]=line[i-1],dx=line[i][0]-x,dy=line[i][1]-y,len=Math.hypot(dx,dy);
      for(;next<len;next+=step) pts.push([x+dx*next/len,y+dy*next/len]);
      next-=len;
    }
    if(pts.length<5) continue;
    for(let j=1;j<pts.length-1;j++){
      const [x,y]=pts[j];
      const block=Math.floor(x*16/span)+3*Math.floor(y*16/span);
      samples.push({type,position:geographic(pts[j]),before:geographic(pts[Math.max(0,j-2)]),
        after:geographic(pts[Math.min(pts.length-1,j+2)]),held:block%4===0});
    }
  }
  // Sample evenly even on very dense maps, independent of download order.
  const stride=Math.max(1,samples.length/9000);
  return Array.from({length:Math.floor(samples.length/stride)},(_,i)=>samples[Math.floor(i*stride)]);
}

export async function referenceSamples(predict,size,types,options){
  const parts=new Map();
  let count=0;
  const {tiles,span}=await fetchWaterTiles(bounds=>lineTilePlan(predict,size,bounds),(buffer,tile)=>{
    const layers=new VectorTile(new PbfReader(new Uint8Array(buffer))).layers;
    const lines=tileLines(layers,tile,types);
    for(const {line} of lines) count+=line.length;
    if(count>400000) throw Error('Vertex limit');
    parts.set(tile,lines);
  },options);
  return sampleLines(tiles.flatMap(tile=>parts.get(tile)),span,size);
}
