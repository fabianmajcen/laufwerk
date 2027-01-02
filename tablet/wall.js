/* The wall screen: one canvas, drawn from store.ts. Came out of wall-screen.html, the
   design prototype with made-up numbers, and keeps its compact style.
   First tap: fullscreen. Then: date and rings = + buttons, year strip = skyline /
   terrain, calendar = Sunset / Aurora. */
import * as store from "./store";
import { TABLET_EMAIL } from "../src/lib/wall/shared";

(function(){
var PAL=[['Sunset','#7450C4','#B5489F','#E4567A','#F57F58','#F9AC4E','#FBDB72'],['Aurora','#4272DB','#2F9BD6','#25BDB7','#43CF8B','#97DD63','#E0EA6B']],NAMES=['Skyline','Terrain'];
var P,FIRST=4,YEAR=0,N=1;
var INK='#fff',M='#a9a79f',DIM='#64625d',OFF='#2c2b29',FUT='#1b1b19',LINE='#262523',T=6.28319,L=56,E=1224,B0=756,YL=606,port=false,DW=1280,DH=800,Q={};
/* two layouts: wide 1280 x 800, upright 800 x 1280 */
function layout(){port=window.innerHeight>window.innerWidth;DW=port?800:1280;DH=port?1280:800;L=port?48:56;E=port?752:1224;B0=port?1232:756;YL=port?1076:606;
 Q=port?{B:752,R0:64,RE:736,RY:706,RS:45,BY:1126,BW:504,MX:568,MW:184}:{B:830,R0:890,RE:1224,RY:188,RS:50,BY:650,BW:774,MX:890,MW:334};}
var MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],LONG=['January','February','March','April','May','June','July','August','September','October','November','December'];
var WD=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],LEN=[31,28,31,30,31,30,31,31,30,31,30,31],TODAY=[];
/* goals as the phone shared them (six colours, so six at most); AMT is today */
var GOAL=[],AMT=[],LOG=[],open=false,hot=-1,closer,LEN0=[31,28,31,30,31,30,31,31,30,31,30,31];
function pad2(n){return n<10?'0'+n:''+n;}
/* day of the year -> "2027-01-31" */
var ISO=[];
function iso(d){if(ISO[d])return ISO[d];var i=0,k=d;while(i<11&&k>LEN[i]){k-=LEN[i];i++;}return ISO[d]=YEAR+'-'+pad2(i+1)+'-'+pad2(k);}
function calendar(){var t=new Date(),y=t.getFullYear(),i,n=t.getDate();if(y!==YEAR){YEAR=y;ISO=[];LEN=LEN0.slice();if((y%4===0&&y%100)||y%400===0)LEN[1]=29;}for(i=0;i<t.getMonth();i++)n+=LEN[i];N=n;FIRST=(new Date(y,0,1).getDay()+6)%7;}
function sync(){var i,t;calendar();t=iso(N);GOAL=store.goals().slice(0,6);AMT=[];TODAY=[];for(i=0;i<GOAL.length;i++){AMT[i]=store.amount(GOAL[i].id,t);TODAY[i]=Math.min(1,AMT[i]/store.target(GOAL[i],t));}}
var cv=document.getElementById('c'),x=cv.getContext('2d'),pal=0,view=0;
try{var sv=localStorage.getItem('wall')||'';if(/^[01][01]$/.test(sv)){pal=+sv.charAt(0);view=+sv.charAt(1);}}catch(e0){}
/* which goals there were on a day: since it was added, or anything logged */
function act(d){var o=[],c,t=iso(d);for(c=0;c<GOAL.length;c++)if(GOAL[c].since<=t||store.amount(GOAL[c].id,t)>0)o.push(c);return o;}
function pr(d,c){if(d===N)return TODAY[c];if(d>N||d<1)return 0;var t=iso(d);return Math.min(1,store.amount(GOAL[c].id,t)/store.target(GOAL[c],t));}
function togo(){var c,t=0;if(!GOAL.length)return '';for(c=0;c<GOAL.length;c++)if(TODAY[c]<1)t++;return t?t+' to go':'All done';}
function total(c){var t=0,d;for(d=1;d<=N;d++)t+=store.amount(GOAL[c].id,iso(d));return t;}
function fmt(n){return String(n).replace(/\B(?=(\d{3})+$)/g,',');}
function mon(){var i=0,d=N;while(d>LEN[i]){d-=LEN[i];i++;}return {i:i,d:d,before:N-d};}
function txt(t,a,b,z,col,al,w){x.fillStyle=col;x.textAlign=al||'left';x.font=(w||'400')+' '+z+'px Roboto,Helvetica,Arial,sans-serif';x.fillText(t,a,b);}
function disc(a,b,r,col){x.beginPath();x.arc(a,b,r,0,T);x.fillStyle=col;x.fill();}
function arc(a,b,r,w,s,e,col,cap){x.beginPath();x.arc(a,b,r,s,e);x.lineWidth=w;x.lineCap=cap||'butt';x.strokeStyle=col;x.stroke();}
function ring(a,b,r,w,c){var p=TODAY[c];x.globalAlpha=0.26;arc(a,b,r,w,0,T,P[c]);x.globalAlpha=1;if(p>0)arc(a,b,r,w,-T/4,-T/4+T*Math.min(1,p),P[c],'round');if(p>=1)disc(a,b,r*0.5,P[c]);}




/* push-ups, pull-ups, km run, minutes: counted goals, then km, then time. Once-a-day
   goals have a ring but no total. Written out: he decided names may show. */
function minutes(name){return /^meditat/i.test(name)?'Minutes meditated':/^stretch/i.test(name)?'Minutes stretched':'Minutes, '+name;}
function totals(a,e,y0,step,z,zl){var i,S=[],c,km=store.km();
 for(c=0;c<GOAL.length;c++)if(!GOAL[c].check&&GOAL[c].unit!=='min')S.push([P[c],GOAL[c].name,total(c)]);
 if(km!==null)S.push([INK,'Kilometres run',km]);
 for(c=0;c<GOAL.length;c++)if(GOAL[c].unit==='min')S.push([P[c],minutes(GOAL[c].name),total(c)]);
 if(!S.length)return;S=S.slice(0,5);txt(YEAR+' so far',a,y0-15,zl+3,INK,'left','500');step=step*5/Math.max(4,S.length);
 for(i=0;i<S.length;i++){x.fillStyle=LINE;x.fillRect(a,y0+i*step,e-a,1.5);disc(a+10,y0+i*step+step*0.57,9,S[i][0]);txt(fmt(S[i][2]),e,y0+i*step+step*0.72,z,INK,'right','500');txt(fit(S[i][1],zl,e-a-46-x.measureText(fmt(S[i][2])).width),a+34,y0+i*step+step*0.68,zl,M);}}
function top(){var c,d,j,z,n=GOAL.length,A=512,B=436,m=mon(),off=(m.before+FIRST)%7,rows=Math.ceil((off+LEN[m.i])/7),cw=(E-A)/7,ch=464/rows,px,py,k,p,s,r=n<5?8:n<6?6.8:5.7,g=r*2.45;
 txt(WD[(N-1+FIRST)%7],L,76,28,M);txt(togo(),B,76,28,INK,'right','500');txt(m.d+' '+LONG[m.i],L-3,146,m.i===8?56:68,INK,'left','500');
 for(c=0;c<n;c++)ring(L+24+c*65.6,206,20.5,7,c);totals(L,B,296,54.5,44,27);
 for(d=0;d<7;d++)txt('MTWTFSS'.charAt(d),A+(d+0.5)*cw,76,26,M,'center','500');
 for(d=1;d<=LEN[m.i];d++){k=m.before+d;px=A+((d-1+off)%7+0.5)*cw;py=96+(Math.floor((d-1+off)/7)+0.5)*ch;
  if(k===N)disc(px,py-13,24,INK);txt(String(d),px,py-2,31,k===N?'#000':k>N?DIM:INK,'center',k===N?'700':'400');if(k>N)continue;z=act(k);
  for(j=0;j<z.length;j++){c=z[j];p=pr(k,c);s=px+(j-(z.length-1)/2)*g;if(p<1)disc(s,py+27,r,OFF);if(p>0)disc(s,py+27,r*Math.max(0.5,Math.sqrt(p)),P[c]);}}}

/* ---- year views, all inside x 56..1224, y 590..756 ---- */
function X(d){return L+d/365*(E-L);}
function months(wk){var i,n=1,m=mon().i,k=(E-L-15)/52;for(i=0;i<12;i++){txt(MON[i],wk?L+(i?Math.ceil((n-1+FIRST)/7):0)*k:X(n-1),YL,21,i===m?INK:DIM,'left',i===m?'500':'400');n+=LEN[i];}}
/* height is always measured against six goals, so older weeks never shrink when a goal is added */
function box(a,b,w,hh,r){x.beginPath();x.moveTo(a+r,b);x.arcTo(a+w,b,a+w,b+hh,r);x.arcTo(a+w,b+hh,a,b+hh,r);x.arcTo(a,b+hh,a,b,r);x.arcTo(a,b,a+w,b,r);x.closePath();}
function rest(y){x.fillStyle='#3a3935';x.fillRect(X(N)+3,y-1,E-X(N)-3,2);}
/* a dot where a goal was added during the year */
function marks(){var c,d,first='9999';for(c=0;c<GOAL.length;c++)if(GOAL[c].since<first)first=GOAL[c].since;for(c=0;c<GOAL.length;c++)if(GOAL[c].since>first)for(d=2;d<=N;d++)if(iso(d)===GOAL[c].since)disc(X(d-1)+4,YL+11,4.5,P[c]);}
/* Monday to Sunday; the days before the first Monday join the first full week */
function weeks(f){var d,q,c,k,v,m=1+(7-FIRST)%7;for(d=m;d<=Math.max(N,m);d+=7){v=[0,0,0,0,0,0];k=0;for(q=d===m?1:d;q<d+7;q++)if(q<=N){k++;for(c=0;c<GOAL.length;c++)v[c]+=pr(q,c);}for(c=0;c<6;c++)v[c]/=k;f(X(d===m?0:d-1),X(Math.min(365,d+6)),v);}}
function skyline(){rest(B0-1);weeks(function(a,b,v){var c,y=B0;for(c=0;c<6;c++){var q=v[c]*22;x.fillStyle=P[c];x.fillRect(a,y-q,b-a-4,q);y-=q;}});}
function six(d,c,w){var i,t=0,s=0,k;for(i=-3*w;i<=3*w;i++){if(d+i<1||d+i>=N)continue;k=Math.exp(-i*i/(2*w*w));s+=k;t+=k*pr(d+i,c);}return s?t/s:0;}
function shape(up,lo,col){var i;x.beginPath();for(i=0;i<up.length;i++)x.lineTo(up[i][0],up[i][1]);for(i=lo.length-1;i>=0;i--)x.lineTo(lo[i][0],lo[i][1]);x.closePath();x.fillStyle=col;x.fill();}
function terrain(){var d,c,up=[],lo=[],y,q,z,K=GOAL.length;rest(B0-1);for(c=0;c<K;c++){up[c]=[];lo[c]=[];}
 for(d=0;d<=N;d++){y=B0;q=X(d);for(c=0;c<K;c++){z=six(Math.max(1,Math.min(N-1,d)),c,4)*22;lo[c].push([q,y+0.6]);y-=z;up[c].push([q,y]);}}
 for(c=0;c<K;c++)shape(up[c],lo[c],P[c]);}
function topP(){var c,d,j,z,n=GOAL.length,m=mon(),off=(m.before+FIRST)%7,rows=Math.ceil((off+LEN[m.i])/7),cw=(E-L)/7,ch=412/rows,px,py,k,p,s,r=n<5?8:n<6?6.8:5.7,g=r*2.45;
 txt(WD[(N-1+FIRST)%7],L,78,30,M);txt(togo(),E,78,30,INK,'right','500');txt(m.d+' '+LONG[m.i],L-4,160,80,INK,'left','500');
 for(c=0;c<n;c++)ring(L+27+c*76,222,23.5,8,c);
 for(d=0;d<7;d++)txt('MTWTFSS'.charAt(d),L+(d+0.5)*cw,304,26,M,'center','500');
 for(d=1;d<=LEN[m.i];d++){k=m.before+d;px=L+((d-1+off)%7+0.5)*cw;py=318+(Math.floor((d-1+off)/7)+0.5)*ch;
  if(k===N)disc(px,py-13,24,INK);txt(String(d),px,py-2,31,k===N?'#000':k>N?DIM:INK,'center',k===N?'700':'400');if(k>N)continue;z=act(k);
  for(j=0;j<z.length;j++){c=z[j];p=pr(k,c);s=px+(j-(z.length-1)/2)*g;if(p<1)disc(s,py+27,r,OFF);if(p>0)disc(s,py+27,r*Math.max(0.5,Math.sqrt(p)),P[c]);}}
 if(!open)totals(L,E,794,49.5,44,29);}

/* ---- workout mode: the plans as they are on the phone ---- */
/* "4 x 20-40s hold", "3 x 5-6 / side", "5 min" -> the numbers to show and to time */
function ex(e){var m=/^(\d+) min/.exec(e.target),lo,hi,u='s';if(m)lo=hi=60*m[1];else{m=/x\s*(\d+)(?:-(\d+))?/.exec(e.target)||[0,'0'];lo=+m[1];hi=+(m[2]||m[1]);u=e.kind==='reps'?'reps':e.kind==='attempts'?'s try':'s';}
 return {id:e.id,n:e.name,sets:e.sets,rest:e.restSec,kind:e.kind==='hold'?'hold':'reps',lo:lo,hi:hi,u:u,side:e.perSide?1:0,note:e.note||'',blk:e.block==='warmup'?1:e.block==='cooldown'?2:0};}
function PLANS(){var o=[],a=store.plans(),i;for(i=0;i<a.length;i++)o.push({k:a[i].id,t:a[i].title,e:(a[i].exercises||[]).map(ex)});return o;}
var mode='home',W0=null,panel='',BT=[],tick,ac=null;
function now(){return +new Date();}
function beep(f,at,len){try{ac=ac||new (window.AudioContext||window.webkitAudioContext)();if(ac.resume)ac.resume();var o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime+at;o.frequency.value=f;g.gain.setValueAtTime(0.5,t);g.gain.linearRampToValueAtTime(0.001,t+len);o.connect(g);g.connect(ac.destination);o.start(t);o.stop(t+len);}catch(z){}}
function clock(s){s=Math.max(0,Math.round(s));var m=Math.floor(s/60);return m+':'+(s%60<10?'0':'')+s%60;}
function ramp(t){var i=Math.min(4,Math.floor(t*5)),f=t*5-i,a=P[i],b=P[i+1],o=[],j;for(j=1;j<7;j+=2)o.push(Math.round(parseInt(a.substr(j,2),16)*(1-f)+parseInt(b.substr(j,2),16)*f));return 'rgb('+o.join(',')+')';}
function range(e){var a=e.lo,b=e.hi;if(a>=60)return clock(a);return a===b?''+a:a+'\u2013'+b;}
function unit(e){return e.lo>=60?'min':e.u;}
function begin(i){W0={p:PLANS()[i],day:iso(N),rp:{},cur:0,done:[],skip:[],t0:now(),rest:0,restLen:0,cued:1,hold:0,half:0,said:0,hist:[],reps:0};mode='work';panel='';beep(660,0,0.15);clearInterval(tick);tick=setInterval(pulse,200);}
function setsAll(){var a=0,b=0,i;for(i=0;i<W0.p.e.length;i++){if(W0.skip[i])continue;a+=W0.done[i]||0;b+=Math.max(W0.p.e[i].sets,W0.done[i]||0);}return [a,b];}
function setDone(){var w=W0,e=w.p.e[w.cur];w.hold=0;w.said=0;if(e.side&&!w.half){w.half=1;return;}w.half=0;w.done[w.cur]=(w.done[w.cur]||0)+1;w.skip[w.cur]=0;w.hist.push(w.cur);w.last=w.cur;if(e.u==='reps')logReps(w.cur,guess(w.cur));if(w.done[w.cur]>=e.sets)w.cur++;if(w.cur>=w.p.e.length){w.cur=left();if(w.cur<0){w.cur=w.last;w.rest=0;stop('done');return;}}w.rest=e.rest?now()+e.rest*1000:0;w.restLen=e.rest;w.cued=0;}
/* first exercise that still has sets open, or -1 */
function left(){var i,w=W0;for(i=0;i<w.p.e.length;i++)if(!w.skip[i]&&(w.done[i]||0)<w.p.e[i].sets)return i;return -1;}
/* reps of a set: as the same set last time, else as the one before, else the plan; he corrects it in the rest */
function guess(i){var e=W0.p.e[i],a=W0.rp[e.id]||[],l=store.lastReps(e.id);return l[a.length]||a[a.length-1]||e.lo||1;}
function countFor(e,n){var g=store.goalOf(e.n);if(g)store.add(g,W0.day,n);}
function logReps(i,n){var e=W0.p.e[i];(W0.rp[e.id]=W0.rp[e.id]||[]).push(n);countFor(e,n);}
function fixReps(by){var e=W0.p.e[W0.last],a=W0.rp[e.id],v;if(!a||!a.length)return;v=Math.max(1,a[a.length-1]+by);countFor(e,v-a[a.length-1]);a[a.length-1]=v;}
function undo(){var w=W0,i,e;if(w.half){w.half=0;return;}i=w.hist.pop();if(i===undefined)return;e=w.p.e[i];if(e.u==='reps'&&w.rp[e.id]&&w.rp[e.id].length)countFor(e,-w.rp[e.id].pop());w.done[i]--;w.cur=i;w.rest=w.hold=w.half=0;}
/* hands the finished session to the phone, which keeps the history */
function hand(){var w=W0,i,e,ok=true,main=0,pg={},sk=[];for(i=0;i<w.p.e.length;i++){e=w.p.e[i];if(w.done[i])pg[e.id]=(pg[e.id]||0)+w.done[i];if(w.skip[i])sk.push(e.id);if(!e.blk){main++;if(!w.done[i]&&!w.skip[i])ok=false;}}
 store.saveSession({date:w.day,planId:w.p.k,planTitle:w.p.t,plannedMainCount:main,status:ok?'done':'partial',startedAt:w.t0,endedAt:w.t1,progress:pg,reps:w.rp,skipped:sk});}
function stop(how){clearInterval(tick);W0.t1=now();if(how!=='drop'&&W0.hist.length)hand();mode=how==='drop'?'home':'sum';if(how!=='drop'){beep(523,0,0.18);beep(659,0.18,0.18);beep(784,0.36,0.4);}}
var LEAD=5;
/* a restart in the middle of a workout goes on where it was */
function remember(){try{if(mode==='work')localStorage.setItem('wall.work',JSON.stringify(W0));else localStorage.removeItem('wall.work');}catch(z){}}
function resume(){try{var w=JSON.parse(localStorage.getItem('wall.work')||'null');if(w&&w.p&&now()-w.t0<4*3600*1000){W0=w;mode='work';clearInterval(tick);tick=setInterval(pulse,200);}}catch(z){}}
function pulse(){var w=W0,t,e;if(mode!=='work')return;if(w.rest&&now()>=w.rest){if(!w.cued){w.cued=1;beep(880,0,0.18);beep(880,0.25,0.18);beep(1175,0.5,0.45);}w.rest=0;}
 if(w.hold){e=w.p.e[w.cur];t=(now()-w.hold)/1000-(e.blk===1||e.lo>=60?0:LEAD);if(t<0){var k=Math.ceil(-t);if(k<=3&&w.said!==-k){w.said=-k;beep(600,0,0.1);}}else if(w.said<=0){w.said=1;if(e.lo<60)beep(1000,0,0.3);}if(t>=e.lo&&w.said<2){w.said=2;beep(784,0,0.35);}if(t>=e.hi&&e.hi>e.lo&&w.said<3){w.said=3;beep(988,0,0.2);beep(988,0.25,0.35);}}
 draw();}
function light(c){var m=/^#(..)(..)(..)$/.exec(c);return !m||0.3*parseInt(m[1],16)+0.6*parseInt(m[2],16)+0.1*parseInt(m[3],16)>118;}
/* a button: remembered for the tap test */
function btn(id,a,b,w,hh,t,style,z,col){box(a,b,w,hh,16);if(style===1){x.fillStyle=col||INK;x.fill();}else if(style===2){x.fillStyle='#262522';x.fill();}else{x.lineWidth=2;x.strokeStyle='#55534d';x.stroke();}
 txt(t,a+w/2,b+hh/2+(z||32)*0.35,z||32,style===1&&light(x.fillStyle)?'#000':INK,'center','500');BT.push([id,a,b,w,hh]);}
function fit(t,z,w,wt){x.font=(wt||'400')+' '+z+'px Roboto,Helvetica,Arial,sans-serif';if(x.measureText(t).width<=w)return t;while(t.length>3&&x.measureText(t+'\u2026').width>w)t=t.slice(0,-1);return t.replace(/ $/,'')+'\u2026';}
function para(t,a,b,z,w,col){var q=t.split(' '),l='',i,m=0;x.font='400 '+z+'px Roboto,Helvetica,Arial,sans-serif';for(i=0;i<q.length;i++){if(x.measureText(l+q[i]).width>w&&l){txt(l,a,b+m*z*1.35,z,col);m++;l='';x.font='400 '+z+'px Roboto,Helvetica,Arial,sans-serif';}l+=q[i]+' ';}txt(l,a,b+m*z*1.35,z,col);}
function pickP(){var i,j,p,e,y,hh=350,a,q,c=ramp(0.45),PL=PLANS();txt('Workout',L-3,104,64,INK,'left','500');btn('home',E-150,44,150,76,'Back',0,28);
 for(i=0;i<Math.min(3,PL.length);i++){p=PL[i];y=152+i*(hh+15);box(L,y,E-L,hh,20);x.fillStyle='#141413';x.fill();if(!i){x.lineWidth=2.5;x.strokeStyle=c;x.stroke();}
  txt('Day '+p.k,L+28,y+62,46,INK,'left','500');txt(p.t+(i?'':', up next'),L+28,y+102,25,i?M:c);btn('go'+i,E-232,y+26,204,86,'Start',i?2:1,32,c);
  for(j=0;j<p.e.length;j++){e=p.e[j];a=L+28+(j>4?336:0);q=y+156+(j%5)*41;txt(fit(e.n,23,206),a,q,23,e.blk?DIM:INK);txt(e.sets+' x '+range(e),a+312,q,21,e.blk?DIM:M,'right');}}}
function pick(){var i,p,j,a,w=376,s,e,q,q2,PL=PLANS();txt('Workout',L-2,92,56,INK,'left','500');btn('home',1064,40,160,72,'Back',0,28);
 for(i=0;i<Math.min(3,PL.length);i++){p=PL[i];a=L+i*(w+20);box(a,150,w,606,20);x.fillStyle='#141413';x.fill();if(i===0){x.lineWidth=2.5;x.strokeStyle=ramp(0.45);x.stroke();}
  txt('Day '+p.k,a+28,212,46,INK,'left','500');if(!i)txt('Up next',a+w-28,210,24,ramp(0.45),'right','500');txt(p.t,a+28,250,24,M);s=0;
  for(j=0;j<p.e.length;j++){e=p.e[j];q=e.sets+' x '+range(e)+(e.u==='s'&&e.lo<60?' s':'');x.font='400 22px Roboto,Helvetica,Arial,sans-serif';q2=x.measureText(q).width;txt(fit(e.n,24,w-68-q2),a+28,308+j*36,24,e.blk?DIM:INK);txt(q,a+w-28,308+j*36,22,e.blk?DIM:M,'right');}
  btn('go'+i,a+24,652,w-48,80,'Start',i===0?1:2,32,ramp(0.45));}}
function work(){var w=W0,p=w.p,e=p.e[w.cur],i,j,n=p.e.length,tot=0,a,q,t,c=ramp(n>1?w.cur/(n-1):0),d=w.done[w.cur]||0,all=setsAll(),R0=Q.R0,RE=Q.RE,O=Q.RY-188;
 txt('Day '+p.k,L,72,34,INK,'left','500');txt(p.t,L+104,72,26,M);txt(clock((now()-w.t0)/1000),E-184,72,34,INK,'right','500');btn('end',E-150,30,150,62,'End',0,26);
 for(i=0;i<n;i++)tot+=p.e[i].sets;a=L;for(i=0;i<n;i++)for(j=0;j<p.e[i].sets;j++){q=(E-L-(n-1)*8)/tot;x.fillStyle=(w.done[i]||0)>j?ramp(i/(n-1)):i===w.cur?'#4a4944':'#22211f';x.fillRect(a,114,q-3,12);a+=q;if(j===p.e[i].sets-1)a+=8;}
 /* right: list, or the rare actions */
 if(panel==='more'){txt('More',R0,190+O,26,M);btn('undo',R0,214+O,RE-R0,96,'Undo last set',2,28);btn('skip',R0,326+O,RE-R0,96,'Skip exercise',2,28);btn('close',R0,438+O,RE-R0,96,'Back to the set',0,28);}
 else if(panel==='end'){txt('End now?',R0,184+O,34,INK,'left','500');txt(all[0]+' of '+all[1]+' sets done',R0,218+O,24,M);if(all[0])btn('count',R0,246+O,RE-R0,96,'Count it',1,28,c);btn('drop',R0,358+O,RE-R0,96,'Discard',2,28);btn('close',R0,470+O,RE-R0,96,'Keep going',0,28);}
 else for(i=0;i<n;i++){q=Q.RY+i*Q.RS;if(i===w.cur){box(R0-16,q-32,RE-R0+32,Q.RS-2,10);x.fillStyle='#22211f';x.fill();}BT.push(['j'+i,R0-16,q-33,RE-R0+32,Q.RS]);var o=w.done[i]||0,k=Math.max(p.e[i].sets,o);txt(fit(p.e[i].n,25,RE-R0-k*17-14,i===w.cur?'500':'400'),R0,q,25,w.skip[i]?DIM:i===w.cur?INK:o>=p.e[i].sets?DIM:M,'left',i===w.cur?'500':'400');for(j=0;j<k;j++)disc(RE-7-(k-1-j)*17,q-8,5.5,j<o?ramp(i/(n-1)):'#3f3e39');}
 btn('more',Q.MX,Q.BY,Q.MW,106,'More',0,28);
 /* left: what to do right now */
 var B=Q.B,BY=Q.BY,BE=L+Q.BW,mid=(L+B)/2;
 if(w.rest){t=(w.rest-now())/1000;txt('Rest',L,196,34,c,'left','500');txt(clock(Math.ceil(t)),mid,470,270,INK,'center','500');x.fillStyle='#22211f';x.fillRect(L,506,B-L,12);x.fillStyle=c;x.fillRect(L,506,(B-L)*Math.min(1,t/w.restLen),12);
  i=w.rp[p.e[w.last].id];if(p.e[w.last].u==='reps'&&i&&i.length){txt(p.e[w.last].side?'Reps a side':'Reps done',L,592,30,M);btn('rm',B-340,548,104,70,'\u2212',2,40);txt(''+i[i.length-1],B-170,600,54,INK,'center','500');btn('rp',B-104,548,104,70,'+',2,40);}
  else txt('Next: '+fit(e.n,30,360)+', set '+(d+1)+' of '+e.sets,L,574,30,INK);
  q=port?150:220;btn('plus',L,BY,q,106,'+30 s',2,port?30:34);btn('norest',L+q+16,BY,BE-L-q-16,106,'Start now',1,38,c);return;}
 txt('Set '+Math.min(d+1,99)+' of '+e.sets+(e.side?w.half?', right side':', left side':''),L,196,34,c,'left','500');txt(fit(e.n,66,B-L,'500'),L-3,268,66,INK,'left','500');
 if(w.hold){t=(now()-w.hold)/1000-(e.blk===1||e.lo>=60?0:LEAD);if(t<0){txt('Get ready',mid,340,34,M,'center');txt(''+Math.ceil(-t),mid,540,240,c,'center','500');}
  else{txt(e.lo>=60?clock(t):''+Math.floor(t),mid,520,250,INK,'center','500');q=e.hi*1.15;x.fillStyle='#22211f';x.fillRect(L,566,B-L,14);x.fillStyle=t>=e.lo?c:'#8b8982';x.fillRect(L,566,(B-L)*Math.min(1,t/q),14);x.fillStyle=INK;x.fillRect(L+(B-L)*e.lo/q-1.5,558,3,30);if(e.hi>e.lo)x.fillRect(L+(B-L)*e.hi/q-1.5,558,3,30);txt(e.lo>=60?clock(e.lo):e.lo+' s',L+(B-L)*e.lo/q,616,24,M,'center');if(e.hi>e.lo)txt(e.hi+' s',L+(B-L)*e.hi/q,616,24,M,'center');}
  btn('set',L,BY,Q.BW,106,'Set done',1,42,c);return;}
 x.font='500 190px Roboto,Helvetica,Arial,sans-serif';a=x.measureText(range(e)).width;txt(range(e),L-6,478,190,INK,'left','500');txt(unit(e),L+a+18,478,52,M);
 if(e.note)para(e.note,L,556,27,B-L,M);btn(e.kind==='hold'?'hold':'set',L,BY,Q.BW,106,e.kind==='hold'?e.lo>=60?'Start timer':'Start hold':e.u==='s try'?'Attempt done':'Set done',1,42,c);}
function sum(){var w=W0,a=setsAll(),i,n=w.p.e.length,CX=DW/2,O=port?240:0;txt('Day '+w.p.k+(left()<0?' done':' counted'),CX,250+O,port?80:96,INK,'center','500');txt(a[0]+' sets in '+clock((w.t1-w.t0)/1000),CX,322+O,38,M,'center');
 for(i=0;i<n;i++)disc(CX+(i-(n-1)/2)*64,430+O,22,w.done[i]?ramp(i/(n-1)):'#22211f');btn('home',CX-200,560+O,400,110,'Back to the wall',1,36,ramp(0.45));}
function press(id){var w=W0,i;if(id==='home'){mode='home';open=false;}else if(id.slice(0,2)==='go')begin(+id.charAt(2));else if(id==='set')setDone();else if(id==='hold'){w.hold=now();w.said=0;beep(600,0,0.08);}
 else if(id==='plus'){w.rest+=30000;w.restLen+=30;}else if(id==='norest')w.rest=0;else if(id==='more')panel=panel==='more'?'':'more';else if(id==='end')panel=panel==='end'?'':'end';else if(id==='close')panel='';
 else if(id==='undo'){undo();panel='';}else if(id==='skip'){w.skip[w.cur]=1;w.hold=w.rest=w.half=0;panel='';i=w.cur+1<w.p.e.length?w.cur+1:left();if(i<0)stop('done');else w.cur=i;}else if(id==='count')stop('done');else if(id==='drop')stop('drop');
 else if(id.charAt(0)==='j'){w.cur=+id.slice(1);w.hold=w.rest=w.half=0;}else if(id==='rm')fixReps(-1);else if(id==='rp')fixReps(1);remember();}

/* the + buttons, in place of the year strip: counted goals first, as in the totals, then
   the once-a-day ones. Goals in minutes are left out: he logs those with the phone's timer. */
function logged(){var o=[],c;for(c=0;c<GOAL.length;c++)if(!GOAL[c].check&&GOAL[c].unit!=='min')o.push(c);for(c=0;c<GOAL.length;c++)if(GOAL[c].check&&GOAL[c].unit!=='min')o.push(c);return o;}
/* width of the workout card beside the buttons, wide layout only */
function side(n){return n<5?250:154;}
/* a counted goal has its one or two steps; a once-a-day goal one wide Done */
function keys(){var G=logged(),n=G.length,w=(E-L-side(n)-18)/n,o=[],c,i,r,st,q=Math.min(366/n,118),y0=1122-n*q,full=port?380:w-18,gap=port?16:8,bw;
 for(r=0;r<n;r++){c=G[r];st=GOAL[c].check?[0]:(GOAL[c].steps||[1]).slice(0,2);bw=(full-(st.length-1)*gap)/st.length;
  for(i=0;i<st.length;i++)o.push({c:c,r:r,v:st[i],x:(port?E-full:L+r*w)+i*(bw+gap),w:bw,y:port?y0+r*q:654,h:port?q-16:96,t:GOAL[c].check?(TODAY[c]>=1?'\u2713':'Done'):'+'+st[i]});}return o;}
function state(c){var g=GOAL[c];return g.check?(TODAY[c]>=1?'done':'open'):AMT[c]+' / '+store.target(g,iso(N));}
/* opens the three plans; says which one is next */
function card(a,b,w,hh){var p=PLANS()[0],big=w>=240,y=b+hh/2;if(!p)return;box(a,b,w,hh,16);x.fillStyle='#1f1e1c';x.fill();BT.push(['workout',a,b,w,hh]);
 if(!big){txt('Workout',a+w/2,y-2,28,INK,'center','500');txt('Day '+p.k,a+w/2,y+28,22,M,'center');return;}
 txt('Workout',a+24,y-3,port?36:32,INK,'left','500');txt(fit('Day '+p.k+(port?', '+p.t:''),port?26:22,w-118),a+24,y+(port?33:28),port?26:22,M);
 disc(a+w-48,y,28,ramp(0.45));x.beginPath();x.moveTo(a+w-56,y-13);x.lineTo(a+w-34,y);x.lineTo(a+w-56,y+13);x.closePath();x.fillStyle='#000';x.fill();}
function pad(){var k=keys(),n=logged().length,w=(E-L-side(n)-18)/n,i,b,c,y,z,u=LOG.length>0;
 for(i=0;i<k.length;i++){b=k[i];c=b.c;if(!i||k[i-1].r!==b.r){if(port){y=b.y+b.h/2;z=b.h>80?34:28;
    if(GOAL[c].check)txt(fit(GOAL[c].name,z,300,'500'),L,y+z*0.35,z,INK,'left','500');else{txt(fit(GOAL[c].name,z,300,'500'),L,y-3,z,INK,'left','500');txt(state(c),L,y+z*0.9,z-7,TODAY[c]>=1?INK:M);}}
   else{z=n>5?21:n>3?24:28;txt(fit(GOAL[c].name,z,w-18,'500'),L+b.r*w,604,z,INK,'left','500');txt(state(c),L+b.r*w,636,22,TODAY[c]>=1?INK:M);}}
  box(b.x,b.y,b.w,b.h,14);x.fillStyle=P[c];x.globalAlpha=hot===i?1:0.26;x.fill();x.globalAlpha=1;txt(b.t,b.x+b.w/2,b.y+b.h/2+12,n>5?28:34,hot===i?'#000':INK,'center','500');}
 /* Undo only takes its room once there is something to undo */
 if(port){card(L,1130,E-L-(u?176:0),102);if(u)btn('undoLog',E-160,1130,160,102,'Undo',0,30);}
 else{w=side(n);card(E-w,584,w,u?84:166);if(u)btn('undoLog',E-w,680,w,70,'Undo',0,26);}}
/* AMOLED: the picture wanders a few pixels, and rests in the dark at night */
var awake=0;
function night(){var h=new Date().getHours();return mode==='home'&&!open&&(h>=23||h<6)&&now()>awake;}
function draw(){P=PAL[pal].slice(1);sync();var mv=Math.floor(now()/240000);var D0=window.devicePixelRatio||1,w=window.innerWidth,H=window.innerHeight,s;layout();s=Math.min(w/DW,H/DH);
 cv.width=Math.round(w*D0);cv.height=Math.round(H*D0);cv.style.width=w+'px';cv.style.height=H+'px';x.fillStyle='#000';x.fillRect(0,0,cv.width,cv.height);
 x.setTransform(D0*s,0,0,D0*s,D0*((w-DW*s)/2+[0,3,5,3,0,-3,-5,-3][mv%8]),D0*((H-DH*s)/2+[4,2,0,-2,-4,-2,0,2][(mv>>1)%8]));BT=[];if(mode!=='home'){(mode==='pick'?port?pickP:pick:mode==='work'?work:sum)();return;}if(port)topP();else top();if(!GOAL.length)txt(store.status.signedIn?'Waiting for the goals from the phone':'',L,port?600:500,28,M);
 if(open)pad();else{months();marks();[skyline,terrain][view]();}
 if(store.status.signedIn&&(!store.status.online||store.status.error))txt(store.status.error?'Not saving: '+store.status.error:'offline, taps are kept',E,port?118:788,20,DIM,'right');
 if(night()){x.fillStyle='rgba(0,0,0,0.72)';x.fillRect(-50,-50,DW+100,DH+100);}}
/* once a minute: midnight, the wandering picture, the night */
setInterval(function(){if(mode!=='work'){var y=YEAR;draw();if(y!==YEAR)store.listen();}},60000);
window.onresize=draw;
cv.onclick=function(ev){var dark=night();awake=now()+60000;stayOn();if(dark){draw();return;}var e=document.documentElement,f=e.requestFullscreen||e.webkitRequestFullscreen,on=document.fullscreenElement||document.webkitFullscreenElement;
 if(!on&&f&&!cv.seen){cv.seen=1;try{var z=f.call(e);if(z&&z['catch'])z['catch'](function(){});}catch(q){}return;}
 var W=window.innerWidth,H=window.innerHeight,s=Math.min(W/DW,H/DH),px=(ev.clientX-(W-DW*s)/2)/s,py=(ev.clientY-(H-DH*s)/2)/s,k,i,b,a;
 function later(){clearTimeout(closer);closer=setTimeout(function(){open=false;LOG=[];draw();},12000);}
 if(mode!=='home'||open)for(i=BT.length-1;i>=0;i--){b=BT[i];if(px<b[1]||px>b[1]+b[3]||py<b[2]||py>b[2]+b[4])continue;if(b[0]==='workout'){clearTimeout(closer);open=false;mode='pick';}else if(b[0]==='undoLog'){a=LOG.pop();if(a)store.add(a[0],a[1],-a[2]);later();}else press(b[0]);draw();return;}
 if(mode!=='home')return;
 if(open){if(py>(port?730:575)){k=keys();for(i=0;i<k.length;i++){b=k[i];if(px<b.x-5||px>b.x+b.w+5||py<b.y-5||py>b.y+b.h+5)continue;
    a=GOAL[b.c];if(a.check){if(TODAY[b.c]>=1)break;b.v=store.target(a,iso(N))-AMT[b.c];}store.add(a.id,iso(N),b.v);LOG.push([a.id,iso(N),b.v]);hot=i;setTimeout(function(){hot=-1;draw();},180);}
   later();}else{open=false;LOG=[];clearTimeout(closer);}draw();return;}
 if(GOAL.length&&(port?py<262||py>742&&py<1040:py<575&&px<474)){open=true;later();draw();return;}
 if(py>=(port?1040:575))view=1-view;else pal=1-pal;try{localStorage.setItem('wall',''+pal+view);}catch(e1){}draw();};
/* the screen stays on by itself; Android lets go of it when the page was hidden */
var lock=null;
function stayOn(){if(lock||!navigator.wakeLock)return;navigator.wakeLock.request('screen').then(function(l){lock=l;l.addEventListener('release',function(){lock=null;});},function(){});}
document.addEventListener('visibilitychange',function(){if(!document.hidden){stayOn();draw();}});stayOn();
/* a new version of this page, looked for every half hour and never during a workout */
var page='';function fresh(){fetch('./index.html',{cache:'no-store'}).then(function(r){return r.ok?r.text():'';}).then(function(t){if(!t)return;if(!page)page=t;else if(t!==page&&mode==='home'&&!open)location.reload();},function(){});}
if(import.meta.env.PROD){fresh();setInterval(fresh,1800000);}
/* sign-in, once per tablet */
var form=document.getElementById('login'),mail=document.getElementById('email'),pass=document.getElementById('password'),wrong=document.getElementById('wrong');
mail.value=TABLET_EMAIL;
form.onsubmit=function(ev){ev.preventDefault();wrong.textContent='';store.signIn(pass.value,mail.value).then(function(){pass.value='';},function(er){wrong.textContent=er.message;});};
resume();
store.open(function(){form.style.display=store.status.signedIn===false?'block':'none';cv.style.display=store.status.signedIn===false?'none':'block';draw();});
draw();
})();
