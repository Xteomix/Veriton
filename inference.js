'use strict';
'use strict';
const RATE=16000, SAMPLES=64600, LIMIT=33554432;
const badFormat=()=>Error('Проверьте формат и целостность файла.');
function gcd(a,b){while(b){[a,b]=[b,a%b]}return a}
function i0(x){let s=1,t=1;for(let k=1;k<40;k++){t*=x*x/(4*k*k);s+=t;if(t<1e-16*s)break}return s}
const cache=new Map();
function resample(x,rate) {
  if(rate===RATE)return x;
  const g=gcd(rate,RATE), up=RATE/g, down=rate/g, max=Math.max(up,down), half=10*max;
  let h=cache.get(rate);
  if(!h){
    h=new Float32Array(2*half+1);let sum=0; const norm=i0(5), tmp=new Float64Array(h.length);
    for(let i=-half;i<=half;i++){
      const a=i/max, v=(i===0?1:Math.sin(Math.PI*a)/(Math.PI*a))/max*i0(5*Math.sqrt(Math.max(0,1-(i/half)**2)))/norm;
      tmp[i+half]=v;sum+=v;
    }
    for(let i=0;i<h.length;i++)h[i]=Math.fround(Math.fround(tmp[i]/sum)*up);
    if(cache.size>=4)cache.delete(cache.keys().next().value);cache.set(rate,h);
  }
  const y=new Float32Array(Math.round(x.length*RATE/rate));
  for(let m=0;m<y.length;m++){
    const c=m*down, start=Math.max(0,Math.ceil((c-half)/up)), end=Math.min(x.length-1,Math.floor((c+half)/up));
    let s=0;for(let n=start;n<=end;n++)s+=x[n]*h[half+c-n*up];
    y[m]=s;
  }
  return y;
}
function validate(x,rate,channels){
  if(!Number.isInteger(rate)||rate<8000||rate>192000||channels<1||channels>8)throw Error('Нужны от 1 до 8 каналов и частота от 8 до 192 кГц.');
  const count=Math.ceil(rate*SAMPLES/RATE);
  if(x.length<count)throw Error('Запись слишком короткая. Нужно минимум 4,0375 секунды.');
  if(x.length>rate*120)throw Error('Максимальная длительность — 2 минуты.');
  if(!x.every(Number.isFinite))throw Error('Некорректный сигнал.');
  const y=resample(x,rate);
  if(!y.every(Number.isFinite))throw Error('Некорректный сигнал.');
  return y;
}
function ascii(d,p,n){let s='';for(let i=0;i<n;i++)s+=String.fromCharCode(d[p+i]||0);return s}
function decodeWav(buf){
  const u=new Uint8Array(buf),d=new DataView(buf);
  if(u.length<12||ascii(u,8,4)!=='WAVE')throw badFormat();
  const le=ascii(u,0,4)==='RIFF';let fmt=-1, data=-1,size=0;
  for(let p=12;p+8<=u.length;){
    const tag=ascii(u,p,4), n=d.getUint32(p+4,le);
    if(n>u.length-p-8)throw badFormat();
    if(tag==='fmt '&&n>=16)fmt=p+8;
    if(tag==='data'){data=p+8;size=n;break;}
    p+=8+n+(n%2);
  }
  if(fmt<0||data<0)throw badFormat();
  let type=d.getUint16(fmt,le), ch=d.getUint16(fmt+2,le),rate=d.getUint32(fmt+4,le),align=d.getUint16(fmt+12,le),bits=d.getUint16(fmt+14,le);
  if(type===65534){if(fmt+40>u.length)throw badFormat();type=d.getUint16(fmt+24,le);}
  if(ch<1||ch>8||rate<8000||rate>192000)throw Error('Нужны от 1 до 8 каналов и частота от 8 до 192 кГц.');
  const b=bits/8;
  if(align!==b*ch||!(type===1&&[8,16,24,32].includes(bits)||type===3&&[32,64].includes(bits)))throw Error('Этот вариант WAV не поддерживается.');
  const len=Math.min(Math.floor(size/align),rate*120+1),x=new Float32Array(len);
  for(let i=0;i<len;i++){let sum=0;for(let j=0;j<ch;j++){
    const p=data+i*align+j*b;let v;
    if(type===3)v=bits===32?d.getFloat32(p,le):d.getFloat64(p,le);
    else if(bits===8)v=(d.getUint8(p)-128)/128;
    else if(bits===16)v=d.getInt16(p,le)/32768;
    else if(bits===32)v=d.getInt32(p,le)/2147483648;
    else {let n=le?u[p]|u[p+1]<<8|u[p+2]<<16:u[p+2]|u[p+1]<<8|u[p]<<16;v=(n<<8>>8)/8388608}
    sum=Math.fround(sum+Math.fround(v));
  }x[i]=sum/ch}
  return validate(x,rate,ch);
}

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
    let rate=0, channels=0, length=0, output;
    function append(result){
      if(!result.samplesDecoded)return;
      if(!rate){
        rate=result.sampleRate;channels=result.channelData.length;
        if(!Number.isInteger(rate)||rate<8000||rate>192000||channels<1||channels>8)throw badFormat();
        output=new Float32Array(rate*120);
      }
      if(result.sampleRate!==rate||result.channelData.length!==channels)throw badFormat();
      if(length+result.samplesDecoded>output.length)throw Error('Максимальная длительность — 2 минуты.');
      for(let i=0;i<result.samplesDecoded;i++){
        let sum=0;
        for(const channel of result.channelData)sum=Math.fround(sum+channel[i]);
        output[length++]=sum/channels;
      }
    }
    for(let i=0;i<u.length;i+=65536)append(await decoder.decode(u.subarray(i,i+65536)));
    if(decoder.flush)append(await decoder.flush());
    if(!output)throw badFormat();
    return validate(output.subarray(0,length),rate,channels);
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
    const t=performance.now(), x=await decode(e.data.buffer || e.data), d=performance.now();
    const total=Math.ceil(x.length/SAMPLES), parts=[];
    for(let i=0;i<total;i++){
      const start=Math.min(i*SAMPLES,x.length-SAMPLES);
      const frame=x.subarray(start,start+SAMPLES);
      self.postMessage({progress:i+1,total});
      const result=frame.every(v=>v===frame[0])?{label:'silent'}:await run(frame);
      parts.push({start:start/RATE,end:(start+SAMPLES)/RATE,...result});
    }
    const labels=new Set(parts.map(p=>p.label).filter(l=>l!=='silent'));
    if(!labels.size)throw Error('Нет пригодного сигнала.');
    self.postMessage({parts,label:labels.size===1?[...labels][0]:'mixed',duration:x.length/RATE,totalMs:performance.now()-t,details:e.data.details? safeDescribe(x,parts):null});
  }catch(err){
    self.postMessage({error:err instanceof Error?err.message:'Не удалось запустить модель.'});
  }
};

function describeSignal(x,parts){
 const rate=RATE, N=512, bins=256, duration=x.length/rate, cols=Math.min(900,Math.ceil(duration*50));
 const wave=[], levels=[], pitch=[], spec=[], flat=[], roll=[], hf=[], cent=[], periodic=[], amps=[];
 let sum=0, peak=0, clipped=0; for(const v of x){sum+=v*v;peak=Math.max(peak,Math.abs(v));if(Math.abs(v)>=.999)clipped++;}
 const db=v=>20*Math.log10(Math.max(v,1e-8));
 const mean=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
 const sd=a=>{if(a.length<2)return null;const m=mean(a);return Math.sqrt(mean(a.map(v=>(v-m)**2)));};
 const med=a=>a.length?[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)]:null;
 for(let c=0;c<cols;c++){let lo=Infinity,hi=-Infinity;for(let i=Math.floor(c*x.length/cols);i<Math.floor((c+1)*x.length/cols);i++){lo=Math.min(lo,x[i]);hi=Math.max(hi,x[i]);}wave.push([lo,hi]);}
 const win=Float64Array.from({length:N},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(N-1)));
 function fft(re,im){for(let i=1,j=0;i<N;i++){let b=N>>1;for(;j&b;b>>=1)j^=b;j^=b;if(i<j)[re[i],re[j]]=[re[j],re[i]];}for(let l=2;l<=N;l*=2){for(let k=0;k<l/2;k++){const a=-2*Math.PI*k/l,co=Math.cos(a),si=Math.sin(a);for(let i=k;i<N;i+=l){let j=i+l/2,r=re[j]*co-im[j]*si,t=re[j]*si+im[j]*co;re[j]=re[i]-r;im[j]=im[i]-t;re[i]+=r;im[i]+=t;}}}}
 for(let c=0;c<cols;c++){const p=Math.max(0,Math.min(x.length-N,Math.round((c+.5)*x.length/cols-N/2)));let re=new Float64Array(N),im=new Float64Array(N);for(let i=0;i<N;i++)re[i]=x[p+i]*win[i];fft(re,im);let m=Array.from({length:bins},(_,i)=>Math.hypot(re[i],im[i])/(N/4));spec.push(m.map(v=>Math.max(-90,db(v))));let t=m.reduce((a,b)=>a+b,0);if(t>1e-5){flat.push(Math.exp(mean(m.slice(1).map(v=>Math.log(v+1e-12))))/(mean(m.slice(1))+1e-12));let a=0,k=0;while(k<bins-1&&(a+=m[k])<.95*t)k++;roll.push(k*rate/N);hf.push(m.slice(Math.ceil(6000*N/rate)).reduce((a,b)=>a+b,0)/t);cent.push(m.reduce((a,b,i)=>a+b*i*rate/N,0)/t);}}
 const hop=320, w=640; let prev=null,jit=[],shim=[];
 for(let p=0;p+hop<=x.length;p+=hop){let e=0;for(let i=p;i<p+hop;i++)e+=x[i]*x[i];levels.push(db(Math.sqrt(e/hop)));if(p+w>x.length)continue;let y=new Float64Array(w/2),mu=0;for(let i=0;i<y.length;i++){y[i]=(x[p+2*i]+x[p+2*i+1])/2;mu+=y[i];}mu/=y.length;for(let i=0;i<y.length;i++)y[i]-=mu;let energy=mean(Array.from(y,v=>v*v)), f=null, best=0; if(energy>1e-7){let r=[];for(let lag=0;lag<=115;lag++){let a=0,b=0,c=0;for(let i=0;i<y.length-lag;i++){a+=y[i]*y[i+lag];b+=y[i]**2;c+=y[i+lag]**2;}r[lag]=a/Math.sqrt(b*c+1e-20);}best=Math.max(...r.slice(16,115));for(let l=16;l<115;l++){if(r[l]>=.65&&r[l]>=best*.92&&r[l]>=r[l-1]&&r[l]>=r[l+1]){let den=r[l-1]-2*r[l]+r[l+1];let d=den? .5*(r[l-1]-r[l+1])/den:0;f=8000/(l+d);break;}}}pitch.push(f);if(f){periodic.push(f);let amp=Math.sqrt(energy);if(prev&&Math.abs(f-prev.f)/f<.15){jit.push(Math.abs(1/f-1/prev.f)/((1/f+1/prev.f)/2));shim.push(Math.abs(db(amp)-db(prev.amp)));}prev={f,amp};}else prev=null;}
 const sorted=[...levels].sort((a,b)=>a-b), floor=sorted[Math.floor(sorted.length*.1)], top=sorted[Math.floor(sorted.length*.95)], thr=Math.min(floor+10,top-25), quiet=levels.filter(v=>v<thr), pauses=[];let n=0;for(const v of [...levels,Infinity]){if(v<thr)n++;else{if(n>=6&&n<=60)pauses.push(n*.02);n=0;}}
 const pct=v=>v==null?null:v*100;
 return {duration,wave,levels,pitch,spec,parts,metrics:[['Длительность',duration,'с','Длина декодированного сигнала.'],['RMS',db(Math.sqrt(sum/x.length)),'дБFS','Среднеквадратичный уровень относительно полной шкалы.'],['Пиковый уровень',db(peak),'дБFS','Максимальная абсолютная амплитуда.'],['Отсчёты у полной шкалы',100*clipped/x.length,'%','Доля отсчётов с модулем не менее 0,999; не доказательство клиппинга.'],['Средняя F0',mean(periodic),'Гц','Средняя оценка частоты периодических колебаний.'],['Медиана F0',med(periodic),'Гц','Середина распределения оценок тона.'],['Разброс F0',sd(periodic),'Гц','Стандартное отклонение оценок тона.'],['Периодические кадры',100*periodic.length/pitch.length,'%','Доля кадров с уверенной автокорреляционной оценкой тона; не VAD.'],['Межкадровый джиттер',jit.length>=10?pct(mean(jit)):null,'%','Приближение изменения периода между соседними кадрами, не клинический цикловой джиттер.'],['Межкадровый шиммер',shim.length>=10?mean(shim):null,'дБ','Приближение изменения амплитуды соседних периодических кадров.'],['Спектральная плоскостность',mean(flat),'','Отношение геометрического и арифметического средних амплитуд спектра.'],['Спектральный спад 95%',med(roll),'Гц','Медианная частота, ниже которой 95% суммы спектральных амплитуд.'],['Спектральный центроид',mean(cent),'Гц','Средневзвешенная по амплитуде частота.'],['Доля спектра выше 6 кГц',pct(mean(hf)),'%','Доля суммы спектральных амплитуд от 6 кГц.'],['Разброс тихих кадров',sd(quiet),'дБ','Изменчивость уровня кадров ниже адаптивного порога.'],['Цифровая тишина',100*levels.filter(v=>v< -75).length/levels.length,'%','Доля кадров ниже −75 дБFS.'],['Паузы 0,12–1,2 с',pauses.length,'','Количество тихих интервалов указанной длины.'],['Неравномерность пауз',pauses.length>=3?sd(pauses)/mean(pauses):null,'','Коэффициент вариации длительности тихих интервалов.'],['Перепад уровней',top-floor,'дБ','Разность 95-го и 10-го процентилей уровня кадров.']]};
}
function safeDescribe(x,parts){try{return describeSignal(x,parts)}catch(e){return {error:String(e)}}}
