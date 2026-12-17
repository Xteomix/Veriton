'use strict';
importScripts('./audio.js');
let session, ort;
async function decode(buf){
  const u=new Uint8Array(buf);
  const tag=ascii(u,0,4);
  if(tag==='RIFF'||tag==='RIFX')return decodeWav(buf);
  let name, cls;
  if(tag==='fLaC'){name='flac-decoder';cls='FLACDecoder'}
  else if(tag==='OggS'){
    const header=ascii(u,0,Math.min(128,u.length));
    if(header.includes('OpusHead')){name='ogg-opus-decoder';cls='OggOpusDecoder'}
    else if(header.includes('fLaC')){name='flac-decoder';cls='FLACDecoder'}
    else if(header.includes('vorbis')){name='ogg-vorbis-decoder';cls='OggVorbisDecoder'}
    else throw badFormat();
  } else if(ascii(u,0,3)==='ID3'||(u[0]===255&&(u[1]&224)===224)){name='mpg123-decoder';cls='MPEGDecoder'}
  else throw badFormat();
  if(!self[name])importScripts('./'+name+'.min.js');
  const decoder=new self[name][cls]();
  try{
    await decoder.ready;
    // Decode only the necessary prefix in bounded chunks, instead of expanding an entire long file.
    let rate=0, channels=0, length=0, output;
    function append(result){
      if(!result.samplesDecoded)return;
      if(!rate){
        rate=result.sampleRate;channels=result.channelData.length;
        if(!Number.isInteger(rate)||rate<8000||rate>192000||channels<1||channels>8)throw badFormat();
        output=Array.from({length:channels},()=>new Float32Array(Math.ceil(rate*SAMPLES/RATE)+512));
      }
      if(result.sampleRate!==rate||result.channelData.length!==channels)throw badFormat();
      const n=Math.min(result.samplesDecoded,output[0].length-length);
      for(let j=0;j<channels;j++)output[j].set(result.channelData[j].subarray(0,n),length);
      length+=n;
    }
    for(let i=0;i<u.length;i+=65536){
      append(await decoder.decode(u.subarray(i,i+65536)));
      if(output&&length===output[0].length)break;
    }
    if((!output||length<output[0].length)&&decoder.flush)append(await decoder.flush());
    if(!output)throw badFormat();
    return mono(output.map(c=>c.subarray(0,length)),rate);
  }finally{decoder.free()}
}
async function run(x){
  if(!session){
    ort=await import('./ort.wasm.min.mjs');
    ort.env.wasm.numThreads=1;
    ort.env.wasm.wasmPaths=new URL('./',self.location.href).href;
    session=await ort.InferenceSession.create(new URL('./voice.onnx',self.location.href).href,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  }
  const results=await session.run({audio:new ort.Tensor('float32',x,[1,SAMPLES])});
  const [a,b]=results.logits.data, margin=a-b;
  if(!Number.isFinite(margin))throw Error('Невозможно оценить сигнал.');
  return {label:margin>=0?'synthetic':'human',margin};
}
self.onmessage=async e=>{
  try{
    const t=performance.now(), x=await decode(e.data), d=performance.now();
    const result=await run(x);
    self.postMessage({...result,decodeMs:d-t,totalMs:performance.now()-t});
  }catch(err){
    self.postMessage({error:err instanceof Error?err.message:'Не удалось запустить модель.'});
  }
};
