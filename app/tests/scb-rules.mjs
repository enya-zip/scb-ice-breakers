import assert from 'node:assert/strict';
import {setup,applyAction,validateAction,isGameOver,viewFor} from '../src/logic.js';
let initial=setup(['p']),snapshot=JSON.stringify(initial);
const shot={type:'shot',angle:-Math.PI/2,power:.7};
const scored=applyAction(initial,'p',shot);
assert.equal(scored.phase,'goal');assert.equal(scored.score,1800);assert.equal(scored.shots,2);
assert.equal(JSON.stringify(initial),snapshot);
assert.deepEqual(scored,applyAction(initial,'p',shot));
assert.equal(viewFor(initial,'watcher').canPlay,false);
for(const action of [null,{},[],{...shot,power:2},{...shot,power:NaN},{...shot,angle:Infinity},{type:'next'},{type:'retry'}])assert.equal(validateAction(initial,'p',action).ok,false);
assert.equal(validateAction(initial,'watcher',shot).ok,false);
assert.equal(validateAction(scored,'p',shot).ok,false);
let missed=initial;
for(let i=0;i<3;i++)missed=applyAction(missed,'p',{type:'shot',angle:0,power:.1});
assert.equal(missed.phase,'failed');assert.equal(isGameOver(missed).over,true);
assert.equal(validateAction(missed,'p',shot).ok,false);
const paths=[
 [[-1.63,.75]],[[-1.615,.85]],[[-1.84,.85]],[[-1.315,.95]],
 [[-1.49438202247191,.55],[-2.153226425494128,1]],[[-1.84,.85]],[[-1.195,.55]],
 [[-1.5191011235955059,.55],[-1.5178481360040572,1]],[[-1.8280898876404494,.8]],[[-1.465,.85]],
 [[-1.8157303370786517,.8],[-1.8002384868885333,.8]], [[-1.5314606741573034,.8],[-1.5884457237251763,1]]
];
let s=initial;
for(let i=0;i<12;i++){
 assert.equal(s.level,i+1);
 for(const [angle,power] of paths[i]){const a={type:'shot',angle,power};assert.equal(validateAction(s,'p',a).ok,true);s=applyAction(s,'p',a);}
 assert.equal(s.phase,'goal','Level '+(i+1)+' must be solvable within three shots');
 assert.ok(s.bodies.every(b=>Number.isFinite(b.x)&&Number.isFinite(b.y)));
 if(i<11)s=applyAction(s,'p',{type:'next'});
}
assert.equal(isGameOver(s).over,true);assert.equal(s.goals,12);
console.log('PASS: deterministic physics, immutable state, input validation, spectator restriction, failure state and all 12 levels solvable.');
