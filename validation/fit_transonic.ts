/** Barrido de los coeficientes TR y error dejando un modelo fuera. */
import {TR} from '../src/core/aero.ts';import {run,errors} from './aero_wt.ts';
const cd=['Cd Arcas','Cd Arcas sin aletas','Cd A53D02','Cd Blue Scout','Cd RM-10 (vuelo)','Cd L8A05 (vuelo)'];
const ev=()=>{const O=run();return cd.map(k=>{const r=O[k].filter(p=>p[0]>=.8&&p[0]<2);const e=r.map(p=>100*(p[2]/p[1]-1));return Math.sqrt(e.reduce((a,x)=>a+x*x,0)/e.length)})};
const G:any[]=[];for(const amp of [.7,1,1.3,1.6,2])for(const exp of [0,.5,1,1.5,2,3])for(const shift of [0,.2])for(const [w0,w1] of [[.84,1.06],[.9,1.06],[.93,1.05]]){Object.assign(TR,{amp,exp,shift,w0,w1});G.push([ev(),amp,exp,shift,w0])}
const m=(e:number[],skip=-1)=>{const f=e.filter((_,i)=>i!==skip);return Math.sqrt(f.reduce((a,x)=>a+x*x,0)/f.length)};
G.sort((a,b)=>m(a[0])-m(b[0]));for(const g of G.slice(0,6))console.log(m(g[0]).toFixed(1),g.slice(1),g[0].map((x:number)=>x.toFixed(0)).join(' '));
console.log('dejando uno fuera:',cd.map((k,i)=>{const b=G.reduce((a,g)=>m(g[0],i)<m(a[0],i)?g:a);return k+' '+b[0][i].toFixed(0)+'%'}).join(', '));
Object.assign(TR,{amp:G[0][1],exp:G[0][2],shift:G[0][3],w0:G[0][4],w1:G[0][4]===.93?1.05:1.06});for(const kb of [1,.7,.5,.3,0]){TR.kb=kb;const O=run();console.log('kb',kb,['CP Arcas','CP Blue Scout','CNa Blue Scout'].map(k=>k+' '+errors(O[k],!k.startsWith('CP')).slice(0,2).map(e=>e?.rms.toFixed(1)).join('/')).join('  '))}
