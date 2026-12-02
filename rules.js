export const meta = {game:"SCB Ice Breakers",minPlayers:1,maxPlayers:1};
const ARENAS = [
  {p:[190,442],h:[190,522],g:[235,108],d:[[106,266],[276,296]],w:110},
  {p:[190,438],h:[190,522],g:[190,108],d:[[108,312],[275,247]],w:108},
  {p:[170,432],h:[190,522],g:[222,108],d:[[190,278],[98,190]],w:106},
  {p:[211,434],h:[190,522],g:[163,108],d:[[188,298],[270,220],[95,250]],w:104},
  {p:[190,435],h:[190,522],g:[190,108],d:[[152,300],[232,300],[95,186]],w:104},
  {p:[170,440],h:[190,522],g:[209,108],d:[[170,325],[253,260],[110,192]],w:100},
  {p:[214,438],h:[190,522],g:[167,108],d:[[190,280],[110,350],[280,180],[107,170]],w:100},
  {p:[190,428],h:[190,522],g:[190,108],d:[[190,310],[100,258],[280,258],[143,190]],w:100},
  {p:[165,435],h:[190,522],g:[225,108],d:[[150,337],[241,297],[280,185],[114,185]],w:96},
  {p:[211,433],h:[190,522],g:[155,108],d:[[222,333],[140,275],[278,237],[102,188]],w:96},
  {p:[190,435],h:[190,522],g:[190,108],d:[[140,330],[240,330],[190,238],[100,170],[281,170]],w:96},
  {p:[184,438],h:[190,522],g:[190,108],d:[[190,329],[110,288],[270,276],[143,187],[235,181]],w:96}
];
function body(id,t,x,y,r,m){return {id,t,x,y,r,m,vx:0,vy:0,a:0,spin:0,hit:false};}
function arena(n){const l=ARENAS[(n-1)%ARENAS.length];return {goalWidth:l.w,bodies:[body(0,"hero",...l.h,19,3.2),body(1,"puck",...l.p,8,0.3),...l.d.map((p,i)=>body(i+2,"defender",...p,20,1.1)),body(9,"goalie",...l.g,24,2.2)]};}
export function setup(players){return {players:[...players],level:1,phase:"aim",shots:3,score:0,hits:0,goals:0,revision:0,mode:"campaign",trace:null,last:null,...arena(1)};}
export function validateAction(s,p,a){
 if(!s.players.includes(p))return {ok:false,error:"Zuschauer können nicht spielen."};
 if(!a||typeof a!=="object")return {ok:false,error:"Ungültiger Spielzug."};
 if(a.type==="start"&&["campaign","training"].includes(a.mode)&&Number.isInteger(a.seed)&&a.seed>=0&&a.seed<=99999999)return {ok:true};
 if(a.type!=="start"&&a.revision!==s.revision)return {ok:false,error:"Bitte auf die Bestätigung warten."};
 if(a.type==="next"&&s.phase==="goal"&&s.level<12)return {ok:true};
 if(a.type==="retry"&&s.mode==="training")return {ok:true};
 if(a.type!=="shot"||s.phase!=="aim"||s.shots<1)return {ok:false,error:"Warte auf den nächsten Versuch."};
 if(!Number.isFinite(a.angle)||Math.abs(a.angle)>Math.PI*2||!Number.isFinite(a.power)||a.power<0.1||a.power>1)return {ok:false,error:"Ungültige Schussrichtung."};
 return {ok:true};
}
function snap(bs){return bs.flatMap(b=>[Math.round(b.x*10)/10,Math.round(b.y*10)/10,Math.round(b.a*100)/100]);}
function simulate(s,angle,power){
 const bs=s.bodies.map(b=>({...b,vx:0,vy:0,spin:0})), hero=bs[0],puck=bs[1];
 hero.vx=Math.cos(angle)*(240+power*660);hero.vy=Math.sin(angle)*(240+power*660);hero.a=angle+Math.PI/2;
 const frames=[snap(bs)],events=[],hitIds=new Set();let goal=false,bank=0,duration=0;
 const dt=1/120;
 for(let step=0;step<660;step++){
  const t=step*dt;let speed=0;
  for(const b of bs){
   b.x+=b.vx*dt;b.y+=b.vy*dt;b.a+=b.spin*dt;
   const f=b.t==="puck"?0.997:0.993;
   b.vx*=f;b.vy*=f;b.spin*=0.986;
   if(b===puck&&b.y<66&&Math.abs(b.x-190)<s.goalWidth/2-b.r){goal=true;events.push({t,k:"goal",x:b.x,y:b.y});break;}
   if(b.x<28+b.r){b.x=28+b.r;b.vx=Math.abs(b.vx)*0.88;if(b===puck){bank++;events.push({t,k:"bank",x:b.x,y:b.y});}}
   if(b.x>352-b.r){b.x=352-b.r;b.vx=-Math.abs(b.vx)*0.88;if(b===puck){bank++;events.push({t,k:"bank",x:b.x,y:b.y});}}
   if(b.y<64+b.r){b.y=64+b.r;b.vy=Math.abs(b.vy)*0.84;}
   if(b.y>572-b.r){b.y=572-b.r;b.vy=-Math.abs(b.vy)*0.84;}
   speed+=Math.abs(b.vx)+Math.abs(b.vy);
  }
  if(goal){frames.push(snap(bs));duration=t;break;}
  for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){
   const a=bs[i],b=bs[j],dx=b.x-a.x,dy=b.y-a.y,rr=a.r+b.r,d2=dx*dx+dy*dy;
   if(d2>=rr*rr)continue;
   const dist=Math.sqrt(d2)||0.001,nx=dx/dist,ny=dy/dist,ia=1/a.m,ib=1/b.m,pen=rr-dist;
   a.x-=nx*pen*ia/(ia+ib);a.y-=ny*pen*ia/(ia+ib);b.x+=nx*pen*ib/(ia+ib);b.y+=ny*pen*ib/(ia+ib);
   const vel=(b.vx-a.vx)*nx+(b.vy-a.vy)*ny;
   if(vel>=0)continue;
   const impulse=-(1.88)*vel/(ia+ib);
   a.vx-=impulse*nx*ia;a.vy-=impulse*ny*ia;b.vx+=impulse*nx*ib;b.vy+=impulse*ny*ib;
   if(-vel>60){
    const target=b.t==="defender"||b.t==="goalie"?b:(a.t==="defender"||a.t==="goalie"?a:null);
    if(target&&!hitIds.has(target.id)){hitIds.add(target.id);target.hit=true;target.spin=(dx>0?1:-1)*Math.min(6,-vel/90);events.push({t,k:"check",x:target.x,y:target.y,n:hitIds.size});}
    else if(a.t==="puck"||b.t==="puck")events.push({t,k:"puck",x:puck.x,y:puck.y});
   }
  }
  if(step%4===3)frames.push(snap(bs));
  duration=t;
  if(step>120&&speed<35)break;
 }
 if(!goal)frames.push(snap(bs));
 for(const b of bs){b.vx=0;b.vy=0;b.spin=0;}
 return {bodies:bs,trace:{frames,events,duration,goal,bank},goal,hits:hitIds.size,bank};
}
export function applyAction(s,p,a){
 if(a.type==="start"){const n=a.mode==="daily"?(a.seed%10)+2:1;return {...setup(s.players),mode:a.mode,level:n,revision:s.revision+1,...arena(n)};}
 if(a.type==="retry"){return {...s,shots:3,phase:"aim",trace:null,last:null,revision:s.revision+1,...arena(s.level)};}
 if(a.type!=="start"&&a.revision!==s.revision)return {ok:false,error:"Bitte auf die Bestätigung warten."};
 if(a.type==="next"){return {...s,level:s.level+1,shots:3,phase:"aim",trace:null,last:null,revision:s.revision+1,...arena(s.level+1)};}
 const sim=simulate(s,a.angle,a.power),shots=s.shots-1;
 const points=sim.hits*120+(sim.goal?1000+shots*400+sim.bank*300:0);
 const phase=sim.goal?"goal":shots===0?"failed":"aim";
 const bs=sim.bodies.map(b=>({...b}));
 if(!sim.goal){bs[0]={...bs[0],x:190,y:522,a:0};if(Math.hypot(bs[1].x-190,bs[1].y-522)<37)bs[1].y=473;}
 return {...s,bodies:bs,trace:sim.trace,shots,score:s.score+points,hits:s.hits+sim.hits,goals:s.goals+(sim.goal?1:0),phase,revision:s.revision+1,last:{goal:sim.goal,points,hits:sim.hits,bank:sim.bank}};
}
export function isGameOver(s){if(s.phase==="failed"&&s.mode!=="training")return {over:true,winner:null};if(s.phase==="goal"&&(s.level===12||s.mode==="daily"))return {over:true,winner:s.players[0]};return {over:false};}
export function viewFor(s,p){return {...s,canPlay:s.players.includes(p)};}
