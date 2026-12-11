// Adapt to curvature in screen pixels, independent of image size and zoom.
// Use the same triangle list for drawing and picking on the warped overlay.
export function adaptiveMesh(project, width, height, size, base=20, tolerance=.35) {
  const cache=new Map(), triangles=[];
  let skipped=0, limited=false;
  const maxDepth=9, units=base*2**(maxDepth+1);
  function vertex(i,j) {
    const key=j*(units+1)+i;
    if (!cache.has(key)) {
      const u=i/units,v=j/units;
      let p=null;
      try {
        const {x,y,lon}=project(u,v);
        if ([x,y,lon].every(Number.isFinite)) p={x,y,lon,sx:u*width,sy:v*height};
      } catch { /* Beyond the projection domain. */ }
      cache.set(key,p);
    }
    return cache.get(key);
  }
  function triangle(a,b,c) {
    if (!a || !b || !c || Math.max(a.lon,b.lon,c.lon)-Math.min(a.lon,b.lon,c.lon)>180) skipped++;
    else triangles.push([a,b,c]);
  }
  function deviation(a,b,m) {
    return m ? Math.hypot(m.x-(a.x+b.x)/2,m.y-(a.y+b.y)/2) : Infinity;
  }
  function cell(i,j,s,depth) {
    const a=vertex(i,j),b=vertex(i+s,j),c=vertex(i+s,j+s),d=vertex(i,j+s);
    if (a&&b&&c&&d && Math.max(a.lon,b.lon,c.lon,d.lon)-Math.min(a.lon,b.lon,c.lon,d.lon)<=180) {
      const h=s/2, mid=vertex(i+h,j+h);
      const samples=[a,b,c,d,mid].filter(Boolean);
      if (samples.every(p=>p.x < -2) || samples.every(p=>p.y < -2) ||
          samples.every(p=>p.x>size.x+2) || samples.every(p=>p.y>size.y+2)) return;
      const error=Math.max(deviation(a,c,mid),deviation(a,b,vertex(i+h,j)),
        deviation(b,c,vertex(i+s,j+h)),deviation(c,d,vertex(i+h,j+s)),deviation(d,a,vertex(i,j+h)));
      if (error>tolerance) {
        if (depth<maxDepth && cache.size<80000) {
          cell(i,j,h,depth+1);
          cell(i+h,j,h,depth+1);
          cell(i,j+h,h,depth+1);
          cell(i+h,j+h,h,depth+1);
          return;
        }
        limited=true;
      }
    }
    triangle(a,b,c);
    triangle(a,c,d);
  }
  const step=units/base;
  for (let j=0;j<units;j+=step) for (let i=0;i<units;i+=step) cell(i,j,step,0);
  return {triangles,skipped,limited};
}
