'use strict';
const RATE=16000, SAMPLES=64600, LIMIT=33554432;
const badFormat=()=>Error('Проверьте формат и целостность файла.');
function gcd(a,b){while(b){[a,b]=[b,a%b]}return a}
function i0(x){let s=1,t=1;for(let k=1;k<40;k++){t*=x*x/(4*k*k);s+=t;if(t<1e-16*s)break}return s}
const cache=new Map();
function resample(x,rate) {
  if(rate===RATE)return x.slice(0,SAMPLES);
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
  const y=new Float32Array(SAMPLES);
  for(let m=0;m<SAMPLES;m++){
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
  x=x.subarray(0,count+512);
  let min=Infinity,max=-Infinity;
  for(let i=0;i<x.length;i++){const v=x[i];if(!Number.isFinite(v))throw Error('В начале записи тишина или некорректный сигнал.');if(i<count){min=Math.min(min,v);max=Math.max(max,v)}}
  if(min===max)throw Error('В начале записи тишина или некорректный сигнал.');
  const y=resample(x,rate);if(!y.every(Number.isFinite)||y.every(v=>v===y[0]))throw Error('Нет пригодного сигнала.');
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
  const len=Math.min(Math.floor(size/align),Math.ceil(rate*SAMPLES/RATE)+512),x=new Float32Array(len);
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
function mono(channels,rate){
  const ch=channels.length;if(!ch||ch>8)throw badFormat();
  const n=Math.min(...channels.map(x=>x.length),Math.ceil(rate*SAMPLES/RATE)+512),x=new Float32Array(n);
  for(let i=0;i<n;i++){let sum=0;for(const c of channels)sum=Math.fround(sum+c[i]);x[i]=sum/ch}
  return validate(x,rate,ch);
}
