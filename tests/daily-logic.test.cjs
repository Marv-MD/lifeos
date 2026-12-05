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
