const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1].replace(/\ninit\(\);/, '\n');
function run(code) {
  const context = vm.createContext({window:{addEventListener(){}},console});
  vm.runInContext(script,context);
  return vm.runInContext(`data={habits:[{id:'a',name:'Sport',freq:[0,2,4]},{id:'b',name:'Lesen',freq:'daily'}],routine:[{id:'r',type:'habit',habitId:'a'},{id:'s',type:'step',name:'Wasser'}],days:{}};${code}`,context);
}
test('routine habits respect selected weekdays',()=>{
  assert.equal(run("dailyItems(new Date(2026,8,8)).routine.length"),1);
  assert.equal(run("dailyItems(new Date(2026,8,7)).routine.length"),2);
});
test('linked habits are not duplicated in the daily list',()=>{
  assert.equal(run("dailyItems(new Date(2026,8,7)).habits.map(h=>h.doneKey).join(',')"),'h:b');
});
test('archived and missing routine habits are excluded',()=>{
  assert.equal(run("data.habits[0].archived=true;data.routine.push({type:'habit',habitId:'missing'});dailyItems(new Date(2026,8,7)).routine.length"),1);
});
test('weekly targets disappear once met, while completed day remains visible',()=>{
  const setup="data.habits[0].freq={perWeek:1};data.days['2026-09-07']={done:{'h:a':true}};";
  assert.equal(run(setup+"dailyItems(new Date(2026,8,8)).routine.length"),1);
  assert.equal(run(setup+"dailyItems(new Date(2026,8,7)).routine.length"),2);
});
test('completion updates the existing record without changing journal data',()=>{
  assert.equal(run("data.days['2026-09-08']={done:{},journal:{highlight:'Behalten'}};setDone('2026-09-08','s:s',true);setDone('2026-09-08','s:s',false);JSON.stringify([isDoneOn('2026-09-08','s:s'),data.days['2026-09-08'].journal.highlight])"),'[false,"Behalten"]');
});
test('empty routines and habits are supported',()=>{
  assert.equal(run("data.habits=[];data.routine=[];const x=dailyItems(new Date());x.routine.length+x.habits.length"),0);
});

test('interval dates reject impossible days, missing dates, and the future',()=>{
  assert.equal(run("JSON.stringify(['','2026-02-30','2026-13-01',dkey(addDays(new Date(),1))].map(validIntervalDate))"),'[false,false,false,false]');
  assert.equal(run("validIntervalDate('2024-02-29')"),true);
});
function intervalSave(input, original=null, logs=['2026-01-02']) {
  return run(`data.intervals=[{id:'test',name:'Testaktivität',emoji:'🔁',log:${JSON.stringify(logs)}}];
    const fields={'#intLogDate':{value:${JSON.stringify(input)}},'#intLogError':{textContent:''}};
    globalThis.document={querySelector:key=>fields[key]};
    save=()=>{};renderIntervals=()=>{};closeIntLog=()=>{};
    intLogTarget='test';intLogOriginal=${JSON.stringify(original)};
    saveIntLog();JSON.stringify({log:data.intervals[0].log,error:fields['#intLogError'].textContent});`);
}
test('interval completion adds a past date in chronological order',()=>{
  assert.deepEqual(JSON.parse(intervalSave('2026-01-01')),{log:['2026-01-01','2026-01-02'],error:''});
});
test('date correction replaces the original without adding an extra entry',()=>{
  assert.deepEqual(JSON.parse(intervalSave('2026-01-03','2026-01-02')),{log:['2026-01-03'],error:''});
});
test('duplicate dates are rejected without changing history',()=>{
  const result=JSON.parse(intervalSave('2026-01-02','2026-01-01',['2026-01-01','2026-01-02']));
  assert.deepEqual(result.log,['2026-01-01','2026-01-02']);
  assert.match(result.error,/schon einen Eintrag/);
});
test('invalid dates never change interval history',()=>{
  const result=JSON.parse(intervalSave('2026-02-30'));
  assert.deepEqual(result.log,['2026-01-02']);
  assert.ok(result.error);
});
test('custom emoji retain joined and multi-codepoint symbols',()=>{
  assert.equal(run("firstEmoji('👨‍👩‍👧‍👦 🌱')"),'👨‍👩‍👧‍👦');
  assert.equal(run("firstEmoji('🛏️')"),'🛏️');
});

test('target interval drives due status and labels',()=>{
  const r=run(`const t=new Date();
    const mk=(daysAgo,every)=>({id:'x'+daysAgo,name:'X',log:daysAgo==null?[]:[dkey(addDays(t,-daysAgo))],every});
    JSON.stringify([mk(3,14),mk(13,14),mk(14,14),mk(16,14),mk(null,14),mk(null,undefined)].map(it=>[intStatus(it),intDueIn(it),intDueLabel(it)]))`);
  assert.deepEqual(JSON.parse(r),[
    ['ok',11,'Fällig in 11 Tagen'],
    ['soon',1,'Morgen fällig'],
    ['due',0,'Heute fällig'],
    ['over',-2,'2 Tage überfällig'],
    ['due',0,'Noch nie eingetragen · fällig'],
    ['none',null,'Noch kein Eintrag'],
  ]);
});
test('intervals without target fall back to the history average',()=>{
  const r=run(`const t=new Date();data.intervals=[{id:'a',name:'A',log:[dkey(addDays(t,-40)),dkey(addDays(t,-30)),dkey(addDays(t,-20))]}];
    JSON.stringify([intTarget(data.intervals[0]),intStatus(data.intervals[0])])`);
  assert.deepEqual(JSON.parse(r),[10,'over']);
});
test('today shows due intervals and keeps ones logged today visible',()=>{
  const r=run(`const t=new Date();data.intervals=[
    {id:'due',name:'Due',log:[dkey(addDays(t,-20))],every:14},
    {id:'ok',name:'Ok',log:[dkey(addDays(t,-2))],every:14},
    {id:'done',name:'Done',log:[dkey(t)],every:14},
    {id:'free',name:'Free',log:[dkey(t)]}];
    intervalsForToday().map(i=>i.id).join(',')`);
  assert.equal(r,'due,done');
});
test('habits are grouped by slot, routine items belong to the morning',()=>{
  const r=run(`data.habits[1].slot='evening';data.habits.push({id:'c',name:'Dehnen',freq:'daily'});
    const x=dailyItems(new Date(2026,8,7));JSON.stringify([...x.routine,...x.habits].map(i=>i.slot))`);
  assert.deepEqual(JSON.parse(r),['morning','morning','evening','day']);
});
test('perfect-day streak counts back from today or yesterday',()=>{
  const r=run(`data.habits=[{id:'b',name:'Lesen',freq:'daily'}];data.routine=[];
    const t=new Date();for(let i=1;i<=3;i++) data.days[dkey(addDays(t,-i))]={done:{'h:b':true}};
    data.days[dkey(addDays(t,-5))]={done:{'h:b':true}};
    const before=perfectStreak(t);setDone(dkey(t),'h:b',true);
    JSON.stringify([before,perfectStreak(t),perfectBest(t)])`);
  assert.deepEqual(JSON.parse(r),[3,4,4]);
});
test('badge count adds open habits and open due intervals',()=>{
  const r=run(`const t=new Date();data.habits=[{id:'b',name:'Lesen',freq:'daily'}];data.routine=[{id:'s',type:'step',name:'Wasser'}];
    setDone(dkey(t),'s:s',true);
    data.intervals=[{id:'i',name:'Bett',log:[dkey(addDays(t,-30))],every:14},{id:'j',name:'Auto',log:[dkey(t)],every:14}];
    openCountToday()`);
  assert.equal(r,2);
});

// ---------- Sync ----------
const syncSetup = `data.meta={};data.intervals=[];
  data.days={'2026-12-01':{done:{'h:b':true},mood:4,focus:'Ziel',journal:{highlight:'privat',gratitude:['a'],notes:'geheim'}}};`;
test('synced day chunks carry ticks, mood, focus and the journal',()=>{
  const r=run(syncSetup+`JSON.stringify(chunkFor('day:2026-12-01'))`);
  assert.deepEqual(JSON.parse(r),{done:{'h:b':true},mood:4,focus:'Ziel',journal:{highlight:'privat',gratitude:['a'],notes:'geheim'}});
});
test('hashing ignores key order, as Postgres jsonb reorders keys',()=>{
  assert.equal(run(`chunkHash({b:1,a:{d:2,c:[1,{y:1,x:2}]}})===chunkHash({a:{c:[1,{x:2,y:1}],d:2},b:1})`),true);
});
test('remote day from an older app version replaces ticks but keeps the local journal',()=>{
  const r=run(syncSetup+`const m={hashes:{},mtimes:{}};
    mergeRemote([{key:'day:2026-12-01',value:{done:{'h:a':true}},client_ts:'2026-12-02T08:00:00Z'}],m,true);
    JSON.stringify(data.days['2026-12-01'])`);
  const d=JSON.parse(r);
  assert.deepEqual(d.done,{'h:a':true});
  assert.equal(d.journal.notes,'geheim');
  assert.equal(d.mood,null);
});
test('newer local change wins over an older remote one, older local change loses',()=>{
  const base=syncSetup+`const m={hashes:{},mtimes:{}};markDirty(m,Date.parse('2026-12-02T10:00:00Z'));`;
  const row=ts=>`[{key:'day:2026-12-01',value:{done:{}},client_ts:'${ts}'}]`;
  assert.equal(run(base+`mergeRemote(${row('2026-12-02T09:00:00Z')},m,false);Object.keys(data.days['2026-12-01'].done).length`),1);
  assert.equal(run(base+`mergeRemote(${row('2026-12-02T11:00:00Z')},m,false);Object.keys(data.days['2026-12-01'].done).length`),0);
});
test('first sync on a new device lets the cloud win, then pushes only local extras',()=>{
  const r=run(syncSetup+`data.days['2026-12-03']={done:{'s:s':true}};
    const m={hashes:{},mtimes:{}};markDirty(m,Date.parse('2026-12-05T10:00:00Z'));
    mergeRemote([{key:'habits',value:[{id:'z',name:'Cloud',freq:'daily'}],client_ts:'2020-01-01T00:00:00Z'}],m,true);
    JSON.stringify({habits:data.habits.map(h=>h.id),pending:pendingItems(m).map(i=>i.key).sort()})`);
  const o=JSON.parse(r);
  assert.deepEqual(o.habits,['z']);
  assert.ok(o.pending.includes('day:2026-12-03'));
  assert.ok(!o.pending.includes('habits'));
});
test('unchanged chunks are not pushed again and cleared days are still synced',()=>{
  const r=run(syncSetup+`const m={hashes:{},mtimes:{}};
    pendingItems(m).forEach(i=>m.hashes[i.key]=i.h);
    const again=pendingItems(m).length;
    data.days['2026-12-01'].done={};data.days['2026-12-01'].mood=null;data.days['2026-12-01'].focus='';
    JSON.stringify([again,pendingItems(m).map(i=>i.key)])`);
  assert.deepEqual(JSON.parse(r),[0,['day:2026-12-01']]);
});

test('weekly reviews, finance months and body entries become chunks; empty weeks are skipped',()=>{
  const r=run(syncSetup+`data.weeks={'2026-49':{oneThing:'Fokus',wins:'',hard:'',learning:'',change:'',checks:{fotos:true},completedAt:'2026-12-06T18:00:00Z'},'2026-48':{oneThing:'',wins:'',hard:'',learning:'',change:'',checks:{}}};
    data.finance={months:{'2026-12':{cash:'1000',depots:2000,wallets:'',note:'x'}}};
    data.body=[{id:'b1',date:'2026-12-01',weight:'84',kfa:'',measures:{taille:'80'},photos:{front:null,back:null,left:null,right:null},note:''}];
    const keys=chunkKeys({hashes:{},mtimes:{}});
    JSON.stringify({keys:keys.filter(k=>/^(week|fin|body):/.test(k)).sort(),week:chunkFor('week:2026-49'),fin:chunkFor('fin:2026-12'),body:chunkFor('body:b1')})`);
  const o=JSON.parse(r);
  assert.deepEqual(o.keys,['body:b1','fin:2026-12','week:2026-49']);
  assert.deepEqual(o.week,{oneThing:'Fokus',checks:{fotos:true},completedAt:'2026-12-06T18:00:00Z'});
  assert.deepEqual(o.fin,{cash:'1000',depots:2000,wallets:'',note:'x'});
  assert.equal(o.body.weight,'84');
  assert.deepEqual(o.body.photos,{front:null,back:null,left:null,right:null});
});
test('deleted finance months and body entries are sent as tombstones and applied remotely',()=>{
  const r=run(syncSetup+`data.finance={months:{'2026-11':{cash:1},'2026-12':{cash:2}}};data.body=[{id:'b1',date:'2026-12-01',photos:{}}];
    const m={hashes:{},mtimes:{}};pendingItems(m).forEach(i=>m.hashes[i.key]=i.h);
    delete data.finance.months['2026-11'];data.body=[];
    const sent=pendingItems(m).map(i=>[i.key,i.value]);
    data.finance.months['2026-11']={cash:1};data.body=[{id:'b1',date:'2026-12-01',photos:{}}];
    applyChunk('fin:2026-11',{deleted:true});applyChunk('body:b1',{deleted:true});
    JSON.stringify({sent,fin:Object.keys(data.finance.months),body:data.body.length})`);
  const o=JSON.parse(r);
  assert.deepEqual(o.sent.sort(),[['body:b1',{deleted:true}],['fin:2026-11',{deleted:true}]]);
  assert.deepEqual(o.fin,['2026-12']);
  assert.equal(o.body,0);
});
test('body entries wait for their photo upload and keep local photos when the cloud path matches',()=>{
  const r=run(syncSetup+`const img='data:image/jpeg;base64,AAAA';
    data.body=[{id:'b1',date:'2026-12-01',photos:{front:img,back:null,left:null,right:null}}];
    const m={hashes:{},mtimes:{}};
    const before=pendingItems(m).some(i=>i.key==='body:b1');
    data.body[0].photoRefs={front:{path:'u/b1-front-x.jpg',h:strHash(img)}};
    const after=pendingItems(m).find(i=>i.key==='body:b1').value.photos.front;
    applyChunk('body:b1',{date:'2026-12-02',weight:'83',photos:{front:'u/b1-front-x.jpg',back:'u/b1-back-y.jpg'}});
    JSON.stringify({before,after,front:data.body[0].photos.front===img,back:data.body[0].photos.back,weight:data.body[0].weight})`);
  assert.deepEqual(JSON.parse(r),{before:false,after:'u/b1-front-x.jpg',front:true,back:'sb:u/b1-back-y.jpg',weight:'83'});
});

test('review streak counts completed weeks back from the current or previous week',()=>{
  // 06.12.2026 ist Sonntag in KW 49
  const r=run(`data.weeks={'2026-48':{completedAt:'x'},'2026-47':{completedAt:'x'},'2026-45':{completedAt:'x'}};
    const a=reviewStreak(new Date(2026,11,6));
    data.weeks['2026-49']={completedAt:'x'};
    JSON.stringify([a,reviewStreak(new Date(2026,11,6))])`);
  assert.equal(r,'[2,3]');
});
test('review is ready with one thing and wins, progress counts answered questions',()=>{
  const r=run(`JSON.stringify([reviewReady({oneThing:'A',wins:' '}),reviewReady({oneThing:'A',wins:'B'}),reviewProgress({oneThing:'A',wins:'B',hard:'',learning:'x',change:'  '})])`);
  assert.equal(r,'[false,true,3]');
});
test('today nudge: weekend for the current week, Monday/Tuesday for last week, gone once done',()=>{
  const r=run(`data.weeks={};
    const sun=pendingReview(new Date(2026,11,6)), mon=pendingReview(new Date(2026,11,7)), wed=pendingReview(new Date(2026,11,9));
    data.weeks['2026-49']={completedAt:'x'};
    JSON.stringify([sun.key,mon.key,mon.last,wed,pendingReview(new Date(2026,11,7))])`);
  assert.equal(r,'["2026-49","2026-49",true,null,null]');
});
test('finance range is calendar based and survives gaps in the data',()=>{
  const months="{'2024-01':{cash:100},'2025-08':{cash:500},'2025-09':{cash:600},'2026-08':{cash:900},'2026-12':{cash:1200}}";
  const r=run(`data.finance={months:${months}};
    const out={};
    for(const k of ['1j','3j','max']){ finRange=k; const ri=finRangeInfo(); out[k]=[ri.base.key,ri.base.total,ri.keys.length,ri.label]; }
    JSON.stringify(out)`);
  assert.deepEqual(JSON.parse(r),{
    '1j':['2025-09',600,3,'1 Jahr'],       // Dez '25 fehlt → letzter Wert davor (Sep '25)
    '3j':['2024-01',100,5,'3 Jahre'],      // vor Dez '23 gibt es nichts → erster Monat
    max:['2024-01',100,5,'Seit Beginn'],
  });
});
test('finance axis labels stay readable and month indices round-trip',()=>{
  const r=run(`JSON.stringify([[0,5,12,15,36,70,200].map(span=>Math.floor(span/finTickStep(span))+1), ymFromIndex(ymIndex('2026-12')), ymFromIndex(ymIndex('2026-01')-1)])`);
  const [counts,a,b]=JSON.parse(r);
  counts.forEach(c=>assert.ok(c>=1&&c<=9,'zu viele Beschriftungen: '+c));
  assert.equal(a,'2026-12'); assert.equal(b,'2025-12');
});
