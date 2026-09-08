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
