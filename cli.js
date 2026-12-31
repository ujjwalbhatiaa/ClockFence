'use strict';
const fs=require('node:fs');
const {solve,verify}=require('./solver');
const examples=require('./cases.json');
try {
  const [source,limit]=process.argv.slice(2);
  const trace=!source ? examples['Clock conflict'] :
    Object.hasOwn(examples,source) ? examples[source] :
    JSON.parse(fs.readFileSync(source==='-'?0:source,'utf8'));
  const results=[false,true].map(independent=>{
    const result=solve(trace,{independent,limit:limit===undefined?100000:Number(limit)});
    if (result.witness && !verify(trace,result)) throw Error('Witness did not replay.');
    return result;
  });
  console.log(JSON.stringify(results,null,2));
  if (results.some(r=>r.status==='unknown')) process.exitCode=2;
} catch (e) {
  console.error(e.message);
  process.exitCode=1;
}
