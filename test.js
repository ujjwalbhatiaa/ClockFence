'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {solve,verify}=require('./solver');
const {oracle,corpus,check}=require('./experiment');
const cases=require('./cases.json');
const recorded=require('./measurements.json');
const clone=structuredClone;

for(const [i,trace] of Object.values(cases).entries()) {
  test(Object.keys(cases)[i],()=>{
    const pair=[[Infinity,4],[6,4],[4,4],[0,0],[Infinity,Infinity]][i];
    assert.deepEqual(oracle(trace),pair);
    for(const model of [0,1]) {
      const result=solve(trace,{independent:!!model});
      assert.equal(result.witness?.radius??Infinity,pair[model]);
      if (result.witness) assert(verify(trace,result));
      else assert.equal(result.status,'impossible');
    }
  });
}
test('1,000 histories, two models, exhaustive comparison and witness replay',()=>{
  assert.deepEqual(check(corpus(recorded.histories)),recorded.summary);
});
test('a search limit is never proof of inconsistency',()=>{
  const r=solve(cases['Clock conflict'],{limit:1});
  assert.equal(r.status,'unknown');
  assert.equal(r.witness,null);
});
test('reject forged order, budget, clock and time',()=>{
  const t=cases['Stale read'], original=solve(t);
  for(const corrupt of [w=>w.steps.reverse(),w=>w.radius--,w=>w.offsets.A++,w=>w.steps[1].point++,
                         w=>w.steps.pop(),w=>w.steps[0].index=2]) {
    const r=clone(original);
    corrupt(r.witness);
    assert(!verify(t,r));
  }
});
test('simultaneous operations can be ordered without moving clocks',()=>{
  let t=cases['Stale read'].map(o=>({...o,start:0,end:0}));
  assert.equal(solve(t).witness.radius,0);
});
test('same-client program order survives arbitrary uncertainty',()=>{
  let t=cases['Stale read'].slice(0,2).map(o=>({...o,client:'X'}));
  for(const independent of [false,true]) assert.equal(solve(t,{independent}).status,'impossible');
});
test('large odd gap rounds up without iterating over possible timestamps',()=>{
  const t=clone(cases['Stale read'].slice(0,2));
  t[1].start=t[1].end=999999999;
  assert.equal(solve(t).witness.radius,499999999);
});
test('invalid fields, unsafe sizes, overlapping streams',()=>{
  const a=cases['Stale read'][0];
  for(const t of [[],null,[a,a],[{}],Array(49).fill(a),
    ...[{kind:'cas'},{value:NaN},{client:'<tag>'},{end:-1},{end:1e10},{start:1.1}].map(p=>[{...a,...p}])])
    assert.throws(()=>solve(t));
  assert.throws(()=>solve([a],{limit:0}));
});
test('client renaming and uniform time translation preserve the optimum',()=>{
  for(const trace of corpus(200)) {
    const changed=trace.map(o=>({...o,start:o.start+123,end:o.end+123,client:'x'+o.client}));
    assert.equal(solve(trace).witness?.radius,solve(changed).witness?.radius);
  }
});
test('CLI handles malformed input and exits distinctly on budget exhaustion',()=>{
  const run=(input,limit)=>require('node:child_process').spawnSync(process.execPath,
    ['cli.js','-',String(limit)],{input,encoding:'utf8'});
  assert.equal(run('{',1).status,1);
  assert.equal(run(JSON.stringify(cases['Clock conflict']),1).status,2);
});
test('explorer loads all examples, cycles every witness, and handles bad JSON',()=>{
  const html=require('node:fs').readFileSync('index.html','utf8');
  const nodes=Object.fromEntries([...html.matchAll(/id="([a-z]+)"/g)].map(m=>
    [m[1],{setAttribute(){},add(){},focus(){}}]));
  require('node:vm').runInNewContext(html.split('<script>')[1].split('</script>')[0],{
    document:{getElementById:id=>nodes[id]},Option:class {}
  });
  assert.equal(nodes.fixed.textContent,'Impossible');
  assert.equal(nodes.loose.textContent,'±4 ms');
  for(const [key,trace] of Object.entries(cases)){
    nodes.examples.value=key;
    nodes.examples.onchange();
    for(const id of ['raw','rigid','free']){
      nodes[id].onclick();
      assert(!nodes.plot.innerHTML.includes('NaN'));
      if(!nodes.player.hidden){
        for(let i=1;i<=trace.length;i++){
          assert(nodes.event.textContent.startsWith(i+' / '));
          nodes.next.onclick();
        }
        assert.equal(nodes.step.value,1);
      }
    }
  }
  nodes.trace.value='{';
  nodes.run.onclick();
  assert.match(nodes.err.textContent,/Previous results retained/);
  nodes.trace.value=JSON.stringify(cases['Alternate order']);
  nodes.run.onclick();
  assert.equal(nodes.fixed.textContent,'±6 ms');
});
