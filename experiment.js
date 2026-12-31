'use strict';
// Independent oracle for SMALL histories only. Enumerate sequentially legal
// permutations first, then brute-force relative shifts with one clock pinned.
const {solve,verify}=require('./solver');
const {performance}=require('node:perf_hooks');

function oracle(trace) {
  const clients=[...new Set(trace.map(o=>o.client))];
  const span=Math.max(...trace.map(o=>o.end))-Math.min(...trace.map(o=>o.start));
  const cap=(clients.length-1)*span;
  const schedules=[];
  function permute(done, rest, value) {
    if (!rest.length) { schedules.push(done); return; }
    const first=new Set();
    for (const op of rest) {
      if (first.has(op.client)) continue;
      first.add(op.client);
      if (op.kind==='read' && op.value!==value) continue;
      permute(done.concat(op),rest.filter(o=>o!==op),op.value);
    }
  }
  permute([],trace,0);
  function fits(order,shifts,r) {
    let time=-Infinity;
    for (const op of order) {
      const shift=shifts.get(op.client) || 0;
      time=Math.max(time,op.start+shift-r);
      if (time>op.end+shift+r) return false;
    }
    return true;
  }
  let fixed=Infinity, independent=Infinity;
  const shifts=new Map();
  for(let r=0;r<=span;r++) {
    if (schedules.some(s=>fits(s,shifts,r))) { independent=r; break; }
  }
  shifts.set(clients[0],0);
  function enumerate(i) {
    if (i===clients.length) {
      const radius=Math.ceil((Math.max(...shifts.values())-Math.min(...shifts.values()))/2);
      if (radius<fixed && schedules.some(s=>fits(s,shifts,0))) fixed=radius;
      return;
    }
    for (let v=-cap;v<=cap;v++) {
      shifts.set(clients[i],v);
      enumerate(i+1);
    }
  }
  if (schedules.length) enumerate(1);
  return [fixed,independent];
}

function corpus(count) {
  let seed=314159;
  const rand=n=>{ seed=(Math.imul(seed,1664525)+1013904223)>>>0; return Math.floor((seed/2**32)*n); };
  return Array.from({length:count},(_,i)=>{
    const trace=[];
    for (let c=0;c<2+i%2;c++) {
      let t=rand(3);
      for(let j=0;j<2;j++) {
        const start=t+rand(3), end=start+rand(2);
        const kind=rand(5)<3?'write':'read';
        trace.push({client:'ABC'[c],kind,value:rand(3),start,end});
        t=end;
      }
    }
    return trace;
  });
}

function check(traces) {
  const assert=require('node:assert/strict');
  const counts={zero:0,positive:0,impossible:0,independentOnly:0,understated:0};
  for (const trace of traces) {
    const [fixed,loose]=oracle(trace);
    for (const independent of [false,true]) {
      const r=solve(trace,{independent});
      const expected=independent?loose:fixed;
      assert.equal(r.status,expected===Infinity?'impossible':'optimal');
      assert.equal(r.witness?.radius??Infinity,expected,JSON.stringify(trace));
      if (r.witness) assert(verify(trace,r));
    }
    assert(loose<=fixed);
    if (fixed===0) counts.zero++;
    else if (fixed===Infinity) counts.impossible++;
    else counts.positive++;
    if (loose<Infinity && fixed===Infinity) counts.independentOnly++;
    if (loose<fixed && fixed<Infinity) counts.understated++;
  }
  return counts;
}

if (require.main===module) {
  const traces=corpus(1000);
  const summary=check(traces);
  const methods=[oracle,t=>[solve(t),solve(t,{independent:true})]];
  const times=[[],[]];
  for(let r=0;r<8;r++) for(let i=0;i<2;i++) {
    const m=(i+r)%2, start=performance.now();
    for(const trace of traces) methods[m](trace);
    if(r) times[m].push(+(performance.now()-start).toFixed(3));
  }
  const median=arr=>[...arr].sort((a,b)=>a-b)[3];
  console.log(JSON.stringify({seed:314159, histories:traces.length, summary,
    node:process.version,platform:process.platform,arch:process.arch,
    oracleMs:times[0],solverMs:times[1],mediansMs:times.map(median)},null,2));
}
module.exports={oracle,corpus,check};
