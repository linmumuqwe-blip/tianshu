
const fs=require('fs');
const dir='src/main/i18n/locales/';
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.json'));
const en=JSON.parse(fs.readFileSync(dir+'en-us.json','utf-8'));
console.log('files:',files.join(' '), 'en-us keys', Object.keys(en).length);
for(const f of files){
  if(f==='en-us.json') continue;
  const o=JSON.parse(fs.readFileSync(dir+f,'utf-8'));
  const missing=Object.keys(en).filter(k=>!(k in o));
  const extra=Object.keys(o).filter(k=>!(k in en));
  console.log(f,'keys',Object.keys(o).length,'missing',missing.length,missing.length?JSON.stringify(missing):'','extra',extra.length,extra.length?JSON.stringify(extra.slice(0,5)):'');
}
