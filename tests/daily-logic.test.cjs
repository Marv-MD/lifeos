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
