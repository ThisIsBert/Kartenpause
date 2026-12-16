import { automaticFit } from './automatic-fit.js';
import { predictor } from './geo-fit.js';
import { ProjectionSearch } from './projection-search.js';
import { referenceSamples } from './water-lines.js';
import { waterFit } from './water-fit.js';

self.onmessage = async ({ data }) => {
  try {
    const models=[];
    const result = automaticFit(data, (index,total)=>self.postMessage({index,total}),
      data.raster ? model=>models.push(model) : undefined);
    if(!data.raster) return self.postMessage({result});
    const def=result.model ? ProjectionSearch.definition(result.model) : result.code;
    const predict=predictor(result.g,def,data.width,data.height);
    let samples;
    try {
      self.postMessage({stage:'tiles'});
      samples=await referenceSamples(predict,Math.max(data.raster.width,data.raster.height),data.types,{
        onProgress:({finished,total})=>self.postMessage({stage:'tiles',index:finished,total})
      });
    } catch {
      return self.postMessage({result,reason:'tiles'});
    }
    self.postMessage({stage:'match'});
    const adjusted=waterFit(data,result,models,samples);
    if(adjusted) self.postMessage({result:adjusted,baseline:result});
    else self.postMessage({result,reason:'weak'});
  } catch (error) {
    self.postMessage({error:error.message});
  }
};
