import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
async function open(room: string) {
 const res = await SELF.fetch("https://game.test/ws/"+room,{headers:{Upgrade:"websocket"}});
 expect(res.status).toBe(101);
 const ws=res.webSocket;if(!ws)throw new Error("Missing socket");ws.accept();
 const frames:any[]=[];ws.addEventListener("message",(e:MessageEvent)=>{if(e.data==="__pong")return;try{frames.push(JSON.parse(String(e.data)));}catch{}});
 async function next(pred:(f:any)=>boolean){for(let i=0;i<150;i++){const f=frames.find(pred);if(f)return f;await scheduler.wait(10);}throw new Error("No matching frame: "+JSON.stringify(frames));}
 return {ws,frames,next,send:(v:unknown)=>ws.send(JSON.stringify(v))};
}
const name=()=> "scb-"+crypto.randomUUID().slice(0,8);
describe("SCB room",()=>{
 it("starts solo and evaluates a shot on the server",async()=>{
  const a=await open(name());a.send({type:"join",playerId:"p"});
  const s=await a.next(f=>f.type==="state"&&f.status==="playing");
  expect(s.meta.game).toBe("SCB Ice Breakers");expect(s.view.shots).toBe(3);expect(s.view.canPlay).toBe(true);
  a.frames.length=0;a.send({type:"action",action:{type:"shot",angle:-Math.PI/2,power:.7}});
  const goal=await a.next(f=>f.type==="state"&&f.view?.phase==="goal");
  expect(goal.view.score).toBe(1800);expect(goal.view.shots).toBe(2);expect(goal.view.trace.goal).toBe(true);
  a.ws.close();
 });
 it("rejects invalid shot power and spectator mutations",async()=>{
  const room=name(),a=await open(room);a.send({type:"join",playerId:"p"});await a.next(f=>f.type==="state"&&f.view);
  a.frames.length=0;a.send({type:"action",action:{type:"shot",angle:0,power:99}});
  expect((await a.next(f=>f.type==="error")).error).toBeTruthy();
  const b=await open(room);b.send({type:"join",playerId:"observer"});
  const s=await b.next(f=>f.type==="state"&&f.view);expect(s.view.canPlay).toBe(false);expect(s.seats).toEqual(["p"]);
  b.frames.length=0;b.send({type:"action",action:{type:"shot",angle:-1.57,power:.7}});
  expect((await b.next(f=>f.type==="error")).error).toBe("spectators cannot act");
  a.ws.close();b.ws.close();
 });
 it("restores the same state after reconnect and isolates other rooms",async()=>{
  const room=name(),a=await open(room);a.send({type:"join",playerId:"p"});await a.next(f=>f.type==="state"&&f.view);
  a.send({type:"action",action:{type:"shot",angle:-Math.PI/2,power:.7}});await a.next(f=>f.type==="state"&&f.view?.score===1800);a.ws.close();
  const b=await open(room);b.send({type:"join",playerId:"p"});const restored=await b.next(f=>f.type==="state"&&f.view);expect(restored.view.score).toBe(1800);
  const c=await open(name());c.send({type:"join",playerId:"q"});const fresh=await c.next(f=>f.type==="state"&&f.view);expect(fresh.view.score).toBe(0);
  b.ws.close();c.ws.close();
 });
 it("blocks unauthenticated and oversized messages",async()=>{
  const a=await open(name());a.send({type:"action",action:{type:"shot",angle:0,power:.5}});
  expect((await a.next(f=>f.type==="error")).error).toBe("join first");
  a.frames.length=0;a.send({type:"action",action:{data:"x".repeat(20000)}});
  expect((await a.next(f=>f.type==="error")).error).toBe("message too large");a.ws.close();
 });
});