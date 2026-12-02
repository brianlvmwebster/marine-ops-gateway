import test from 'node:test';
import assert from 'node:assert/strict';
import {completeLogout,centralLogoutUrl} from '../helpers/logout-flow.mjs';
function setup(postLogout,production=true){const events=[];return {events,args:{production,postLogout,queryClient:{cancelQueries:async()=>events.push('cancel'),clear:()=>events.push('clear'),setQueryData:(key,value)=>events.push(['session',value])},redirect:url=>events.push(url)}};}
test('production waits for logout before handing off to central session logout',async()=>{let finish;const s=setup(()=>new Promise(resolve=>{finish=resolve;}));const pending=completeLogout(s.args);await Promise.resolve();assert.deepEqual(s.events,['cancel']);finish({success:true});await pending;assert.deepEqual(s.events,['cancel',centralLogoutUrl]);});
test('failed logout preserves authenticated state and does not redirect',async()=>{for(const post of [async()=>({error:'Denied'}),async()=>{throw Error('Offline');}]){const s=setup(post);await assert.rejects(completeLogout(s.args));assert.deepEqual(s.events,['cancel']);}});
test('staging clears private cached data without refetching or central redirect',async()=>{const s=setup(async()=>({success:true}),false);await completeLogout(s.args);assert.deepEqual(s.events,['cancel','clear',['session',null]]);});
