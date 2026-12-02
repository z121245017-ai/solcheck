import {liveCheck} from './core/sources.mjs'
self.onmessage=async({data})=>{
  try {
    const report=await liveCheck(data.mint,{...data.settings,onProgress:part=>self.postMessage({kind:'progress',report:part})})
    self.postMessage({kind:'complete',report})
  } catch(error){self.postMessage({kind:'error',message:error.message})}
}
