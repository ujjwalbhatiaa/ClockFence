/* ClockFence: exact bounded search for a single read/write register.
 * Shared by the command line, test suite and offline explorer.
 */
'use strict';
const ClockFence = (() => {
  function parse(trace) {
    if (!Array.isArray(trace) || !trace.length || trace.length > 48)
      throw Error('Supply an array of 1–48 operations.');
    const groups = new Map();
    trace.forEach((op, i) => {
      if (!op || typeof op.client !== 'string' || !/^[A-Za-z0-9_-]{1,16}$/.test(op.client)
          || !['read','write'].includes(op.kind) || !Number.isSafeInteger(op.value)
          || ![op.start,op.end].every(t => Number.isInteger(t) && t >= 0 && t <= 1e9)
          || op.start > op.end)
        throw Error('Invalid client, kind, value or interval at row ' + (i+1));
      if (!groups.has(op.client)) groups.set(op.client, []);
      const list = groups.get(op.client);
      if (list.length && list[list.length-1].end > op.start)
        throw Error('Client ' + op.client + ' must be sequential and locally ordered.');
      list.push({...op, index:i});
    });
    if (groups.size > 8) throw Error('At most 8 clients.');
    return {names:[...groups.keys()], queues:[...groups.values()]};
  }

  // d[i][j] is the tightest known upper bound on offset[j] - offset[i].
  // Add u -> v of weight w to a closed matrix. An improving simple path
  // uses this edge once. A negative return cycle makes the order impossible.
  function tighten(d, u, v, w) {
    if (w >= d[u][v]) return d;
    if (d[v][u] + w < 0) return null;
    return d.map((row, i) => row.map((old, j) =>
      Math.min(old, d[i][u] + w + d[v][j])));
  }

  function solve(trace, {limit=100000, independent=false}={}) {
    const {names,queues}=parse(trace), n=names.length;
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000000)
      throw Error('Search budget must be an integer from 1 to 1000000.');
    const pos=Array(n).fill(0), order=[], seen=new Set();
    const initial=names.map((_,i)=>names.map((_,j)=>i===j ? 0 : Infinity));
    let best=Infinity, witness=null, exhausted=false;
    const stats={expanded:0, cycles:0, dominated:0, repeated:0, blocked:0};

    function visit(value, d, lower, latest) {
      if (lower >= best) { stats.dominated++; return; }
      if (order.length === trace.length) {
        best=lower;
        const offsets=independent ? null : names.map((_,j)=>
          best + Math.min(...d.map(row=>row[j])));
        let point=-Infinity;
        const steps=order.map(i=>{
          const op=trace[i], shift=independent ? -best : offsets[names.indexOf(op.client)];
          point=Math.max(point,op.start+shift);
          return {index:i, point};
        });
        witness={radius:best, offsets:offsets && Object.fromEntries(names.map((name,i)=>[name,offsets[i]])), steps};
        return;
      }
      // The same positions and value can have different clock constraints.
      // Compare the entire closure, never just a subset of completed requests.
      const key=pos.join(',')+'|'+value+'|'+(independent ? lower : d.join(';'));
      if (seen.has(key)) { stats.repeated++; return; }
      if (stats.expanded>=limit) { exhausted=true; return; }
      seen.add(key);
      stats.expanded++;
      const options=[];
      for (let c=0;c<n;c++) {
        const op=queues[c][pos[c]];
        if (!op) continue;
        if (op.kind==='read' && op.value!==value) { stats.blocked++; continue; }
        let next=d, bound=lower;
        if (independent) {
          // Widen both endpoints independently by the same global radius.
          bound=Math.max(bound, Math.ceil((latest-op.end)/2));
        } else {
          // Every prior start must fit before this end. For each client
          // the last consumed operation has the greatest local start.
          for (let i=0;i<n && next;i++) {
            if (pos[i]) next=tighten(next,c,i,op.end-queues[i][pos[i]-1].start);
          }
          if (!next) { stats.cycles++; continue; }
          if (next!==d) for (const row of next)
            bound=Math.max(bound, Math.ceil(-Math.min(...row)/2));
        }
        options.push({op,c,next,bound});
      }
      options.sort((a,b)=>a.bound-b.bound || a.op.end-b.op.end);
      for (const {op,c,next,bound} of options) {
        if (exhausted || best===0) return;
        pos[c]++; order.push(op.index);
        visit(op.kind==='write'?op.value:value,next,bound,Math.max(latest,op.start));
        order.pop(); pos[c]--;
      }
    }
    visit(0,initial,0,-Infinity);
    return {model:independent?'independent':'fixed',
      status:exhausted?'unknown':witness?'optimal':'impossible',witness,stats};
  }

  // Replay a certificate without consulting the search graph.
  function verify(trace, result) {
    const {names,queues}=parse(trace);
    const w=result.witness, fixed=result.model==='fixed';
    if (!w || !['fixed','independent'].includes(result.model)
        || !Number.isSafeInteger(w.radius) || w.radius<0 || !Array.isArray(w.steps)
        || w.steps.length!==trace.length) return false;
    if (fixed && !names.every(c=>Number.isSafeInteger(w.offsets?.[c]) &&
        Math.abs(w.offsets[c])<=w.radius)) return false;
    let last=-Infinity, value=0;
    for (const step of w.steps) {
      if (!step || !Number.isInteger(step.index) || !Number.isSafeInteger(step.point)) return false;
      const {index,point}=step, op=trace[index];
      if (!op || queues[names.indexOf(op.client)].shift()?.index!==index) return false;
      const a=fixed?w.offsets[op.client]:-w.radius, b=fixed?a:w.radius;
      if (point<last || point<op.start+a || point>op.end+b) return false;
      if (op.kind==='read' && op.value!==value) return false;
      last=point;
      value=op.value;
    }
    return true;
  }
  return {solve,verify};
})();
if (typeof module!=='undefined') module.exports=ClockFence;
