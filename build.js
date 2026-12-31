'use strict';
const fs=require('node:fs');
const read=name=>fs.readFileSync(name,'utf8');
const data=JSON.stringify(require('./cases.json')).replaceAll('<','\\u003c');
const html=read('explorer.html').replace('/*EXAMPLES*/{}',()=>data)
  .replace('/*ENGINE*/',()=>read('solver.js'));
fs.writeFileSync('index.html',html);
