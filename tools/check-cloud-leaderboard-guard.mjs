/** 两支云函数的离线回归。记录查询次数，验证拒绝的请求没有写入。 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';

const require=createRequire(import.meta.url);
const {competitionWeek}=require('../cloudfunctions/arenaWeekly/weekly-core');
const {loadDailyBoard,dailyWeek}=require('../cloudfunctions/worldLeaderboard/daily-weekly');
const key=(...values)=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
let now=Date.parse('2026-12-16T10:00:00+08:00'),owner='a';
const history=[],warnings=[],tables={};
const table=name=>tables[name]??=new Map();
const calls=kind=>history.filter(x=>x.kind===kind);
const matches=(value,filter)=>filter?.gt!==undefined?value>filter.gt:filter?.in?filter.in.includes(value):value===filter;
const db={
    command:{gt:gt=>({gt}),in:ids=>{assert.ok(ids.length<=10);return {in:ids};}},
    runTransaction(work){history.push({kind:'transaction'});return work(db);},
    collection(name){
        const rows=table(name);
        return {
            doc(id){return {
                async get(){
                    history.push({kind:'read',name,id});
                    if(!rows.has(id))throw Object.assign(Error('Document not found'),{errCode:-501001});
                    return {data:{_id:id,...rows.get(id)}};
                },
                async set({data}){history.push({kind:'write'});rows.set(id,{...data});},
                async update({data}){assert.ok(rows.has(id));history.push({kind:'write'});rows.set(id,{...rows.get(id),...data});},
            };},
            where(filter){
                let field,limit;
                const select=()=>Array.from(rows,([_id,data])=>({_id,...data}))
                    .filter(row=>Object.entries(filter).every(([k,v])=>matches(row[k],v)));
                return {
                    orderBy(key,direction){assert.equal(direction,'desc');field=key;return this;},
                    limit(n){limit=n;return this;},
                    async get(){
                        history.push({kind:'query',name,filter,field,limit});
                        const data=select();
                        if(field)data.sort((a,b)=>b[field]-a[field]);
                        return {data:data.slice(0,limit)};
                    },
                    async count(){history.push({kind:'count',name});return {total:select().length};},
                };
            },
        };
    },
};
function handler(name){
    const file=new URL('../cloudfunctions/'+name+'/index.js',import.meta.url),local=createRequire(file);
    const cloud={init(){},database:()=>db,getWXContext:()=>({OPENID:owner})};
    const exports={};
    runInNewContext(readFileSync(file,'utf8'),{
        exports,Date:{now:()=>now},Buffer,require:id=>id==='wx-server-sdk'?cloud:local(id),
        console:{warn:(...args)=>warnings.push(args),error:console.error},
    });
    return async event=>{history.length=0;return structuredClone(await exports.main(event));};
}
const world=handler('worldLeaderboard'),arena=handler('arenaWeekly');
const scores=table('world_scores');
scores.set(owner,{level:2});
await assert.rejects(loadDailyBoard(db,owner,now),/成功通关普通模式3关后解锁每日挑战/);
assert.deepEqual(history.map(h=>h.name),['world_scores']);
scores.set(owner,{normalCompleted:3});
assert.equal((await world({action:'daily-board'})).board.mine,null);
assert.deepEqual(history.map(h=>h.name),['world_scores','daily_region_weeks']);
scores.get(owner).daily={region:'gansu'};
const week=dailyWeek(now).id;
const ownId=createHash('sha256').update([owner,week,'gansu'].join('|')).digest('hex');
table('daily_player_weeks').set(ownId,{points:2});
table('daily_region_weeks').set('row',{week,region:'gansu',points:6});
const daily=await world({action:'daily-board'});
assert.deepEqual([daily.board.mine.points,daily.board.mine.contribution],[6,2]);
assert.deepEqual(history.map(h=>h.name),['world_scores','daily_region_weeks','daily_player_weeks']);
assert.equal(calls('query')[0].limit,100);
table('daily_player_weeks').set(ownId,{points:-1});
await assert.rejects(loadDailyBoard(db,owner,now),/Invalid player contribution/);
console.log('PASS 每日榜先校验解锁，零事务，未选区不查个人贡献');

function rejected(result){
    assert.equal(result.ok,false);
    assert.ok(result.error);
    assert.equal(calls('write').length,0);
}
owner='fresh';
const submit=(level,seconds)=>world({action:'submit',level,seconds});
const merge=completed=>world({action:'progress-merge',owner,completed});
rejected(await submit(999999,5));
rejected(await submit(1,0));
assert.ok((await submit(1,1)).ok);
rejected(await submit(2,4));
assert.ok((await submit(2,5)).ok);
rejected(await submit(23,5));
assert.ok((await submit(22,840)).ok);
owner='migrate';
rejected(await merge(1000000));
rejected(await merge(5001));
assert.equal((await merge(5000)).completed,5000);
rejected(await merge(5031));
assert.equal((await merge(5030)).completed,5030);
now+=3600000;
rejected(await merge(5091));
assert.equal((await merge(5090)).completed,5090);
rejected(await submit(5111,5));
assert.ok((await submit(5110,5)).ok);
owner='legacy';
scores.set(owner,{level:6789,seconds:0,score:6789360,progressRevision:0});
assert.equal((await merge(6789)).completed,6789);
assert.equal(scores.get(owner).seconds,0);
assert.equal((await merge(50)).completed,6789);
assert.equal(calls('write').length,0);
console.log('PASS 新成绩耗时、20 关跨度、旧档迁移、离线增量与历史高分保留');

scores.clear();
const periodId=competitionWeek(now).id,thrones=table('arena_weekly_thrones');
for(let i=0;i<55;i++){
    const playerId='p'+i,points=100-(i===2?1:i);
    scores.set(playerId,{level:points,seconds:10,score:points*1000+350});
    table('arena_weekly_scores').set(key(playerId,periodId),{periodId,playerId,points});
    thrones.set(playerId,{periodId,playerId,attemptId:'old'+i,publishedAt:10,score:20});
}
owner='p2';
for(const [api,defaultLimit] of [[world,20],[arena,50]]){
    for(const limit of [undefined,0,51,-1,3.5,'8',null,50,3,1]){
        const result=await api({action:'list',limit});
        const size=[1,3,50].includes(limit)?limit:defaultLimit;
        assert.equal(result.entries.length,size);
        assert.equal(result.self.rank,2);
        assert.equal(calls('count').length,size===1?1:0);
        if(size>=3)assert.deepEqual(result.entries.slice(0,3).map(r=>r.rank),[1,2,2]);
    }
    owner='unranked';
    assert.equal((await api({action:'list'})).self,null);
    assert.equal(calls('count').length,0);
    owner='p2';
}
console.log('PASS 双榜 limit、并列排名、榜内及未上榜零 count，榜外只 count 一次');

const legacyQueries=()=>calls('query').filter(q=>q.name==='arena_weekly_thrones'&&!q.filter.kind);
const target=(playerId,attemptId,publishedAt)=>({playerId,attemptId,periodId,publishedAt,score:20});
thrones.set('current',{...target('p0','active',20),kind:'active'});
thrones.set('newer',target('p1','latest',30));
thrones.set('fake',{...target('p1','fake',50),_openid:'x'});
thrones.set('fake-active',{...target('p2','fake-active',60),kind:'active',_openid:'x'});
thrones.delete('p3');
let result=await arena({action:'list'});
assert.deepEqual(result.entries.slice(0,4).map(r=>r.target?.attemptId),['active','latest','old2',undefined]);
assert.deepEqual(legacyQueries().map(q=>q.filter.playerId.in.length),[10,10,10,10,9]);
assert.ok(legacyQueries().every(q=>q.limit===100&&q.field==='publishedAt'&&!q.filter.playerId.in.includes('p0')));
for(let i=0;i<100;i++)thrones.set('heavy'+i,target('p1','many'+i,100+i));
result=await arena({action:'list',limit:3});
assert.deepEqual(result.entries.map(r=>r.target.attemptId),['active','many99','old2']);
assert.equal(legacyQueries().length,2);
assert.equal(legacyQueries()[1].filter.playerId,'p2');
console.log('PASS 49 人缺指针只查 5 批，过滤非法记录，满 100 条时只补查漏掉的玩家');

owner='compact';
const attempt=(await arena({action:'start',nonce:'guard'})).attempt;
const base={basePoints:14,comboPoints:3,totalPoints:17,moveCount:12,elapsedMs:60000};
const send=extra=>arena({action:'submit',attemptId:attempt.id,score:{...base,...extra}});
now+=45000;
for(const bad of [
    {elapsedMs:60001},{basePoints:1001,totalPoints:1004},{comboPoints:1001,totalPoints:1015},
    {basePoints:999999,comboPoints:0,totalPoints:999999},{totalPoints:16},{moveCount:0},{moveCount:-1},
]){
    const count=warnings.length;
    const reply=await send(bad);
    rejected(reply);
    assert.equal(warnings.length,count+1);
    assert.equal(warnings.at(-1)[0],'[arenaWeekly] rejected suspicious score');
    assert.equal(warnings.at(-1)[1].reason,reply.error);
}
const accepted=await send({});
assert.equal(accepted.receipt.points,17);
assert.deepEqual((await send({totalPoints:999999})).receipt,accepted.receipt);
assert.equal(calls('write').length,0);
const paused=(await arena({action:'start',nonce:'pause'})).attempt;
now+=300000;
assert.equal((await arena({action:'submit',attemptId:paused.id,score:base})).receipt.points,17);
const empty=(await arena({action:'start',nonce:'empty'})).attempt;
const zero={basePoints:0,comboPoints:0,totalPoints:0,moveCount:0,elapsedMs:0};
assert.equal((await arena({action:'submit',attemptId:empty.id,score:zero})).receipt.points,0);
console.log('PASS 擂台时差 15 秒边界、暂停、异常分数、零操作、日志、拒绝不落账与重试幂等');
