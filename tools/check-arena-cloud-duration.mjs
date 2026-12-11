/** 保留真实逐帧计时顺序，防止十分钟正常牌局超过旧3万条审计上限。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {GameSession,generateArenaLevel}=require('../cloudfunctions/arenaWeekly/rules.js');
const {verify,VERSION,MAX_COMMANDS}=require('../cloudfunctions/arenaWeekly/verify.js');
const attempt={id:'duration-regression',seed:17,createdAt:1000000,rulesVersion:VERSION};
const s=new GameSession({level:generateArenaLevel(attempt.seed,attempt.id).level,mode:'arena',roundId:attempt.id,recordArenaTrace:true,nextSessionId:()=> 'duration'});
try{
 for(let n=0;n<37500;n++)assert.equal(s.dispatch({kind:'advance-time',sessionId:'duration',elapsedMs:16,comboElapsedMs:0}).accepted,true);
 assert.equal(s.getSnapshot().phase,'Lost');
 assert.equal(s.dispatch({kind:'finish-arena',sessionId:'duration',reason:'time-expired'}).accepted,true);
 const trace=s.getArenaTrace();assert.equal(trace.length,37501);
 const r=verify(attempt,trace,attempt.createdAt+600000);assert.equal(r.elapsedMs,600000);assert.equal(r.awardedPoints,0);
 assert.throws(()=>verify(attempt,trace,attempt.createdAt),/server age/);
 assert.throws(()=>verify(attempt,new Array(MAX_COMMANDS+1),attempt.createdAt+600000),/command count/);
 console.log('PASS: 37501-command ten-minute replay accepted; impossible age and oversized trace rejected');
}finally{s.dispose();}
