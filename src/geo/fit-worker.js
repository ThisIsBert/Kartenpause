import { automaticFit } from './automatic-fit.js';

self.onmessage = ({ data }) => {
  try {
    const result = automaticFit(data, (index,total)=>self.postMessage({index,total}));
    self.postMessage({result});
  } catch (error) {
    self.postMessage({error:error.message});
  }
};
