const {generateArenaLevel,GameSession}=require('./rules');
const VERSION='arena-cloud-v1-endless10-magnet1';
// 10分钟60～144Hz会产生36000～86400条计时命令，必须保留原顺序以复现revision。
const MAX_COMMANDS=100000;
function verify(attempt,commands,now){
 if(attempt.rulesVersion!==VERSION)throw Error('Rules version expired');
 if(!Array.isArray(commands)||commands.length>MAX_COMMANDS)throw Error('Invalid command count');
 const generated=generateArenaLevel(attempt.seed,attempt.id);
 const s=new GameSession({level:generated.level,mode:'arena',roundId:attempt.id,nextSessionId:()=> 'cloud-replay'});
 let elapsed=0;try{
  for(const input of commands){
   if(!input||!['select','use-tool','advance-time','settle-layout','revive','expand-buffer','finish-arena'].includes(input.kind))throw Error('Invalid replay command');
   if(input.kind==='advance-time'){if(!Number.isFinite(input.elapsedMs)||input.elapsedMs<=0)throw Error('Invalid elapsed time');elapsed+=input.elapsedMs;}
   const r=s.dispatch({...input,sessionId:'cloud-replay'});if(!r.accepted)throw Error('Replay rejected: '+r.reason);
  }
  const snapshot=s.getSnapshot();
  if(snapshot.arenaOutcome?.outcome!=='won'&&snapshot.phase!=='Won')throw Error('Round not finished');
  if(elapsed>Math.max(0,now-attempt.createdAt)+5000)throw Error('Elapsed exceeds server age');
  return{awardedPoints:snapshot.arenaScore.totalPoints,basePoints:snapshot.arenaScore.basePoints,comboPoints:snapshot.arenaScore.comboPoints,moveCount:snapshot.moveCount,elapsedMs:elapsed};
 }finally{s.dispose();}
}
module.exports={verify,VERSION,MAX_COMMANDS};
