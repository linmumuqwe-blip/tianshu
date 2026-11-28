
const fs=require('fs');
const en=JSON.parse(fs.readFileSync('src/renderer/i18n/locales/en-us.json','utf-8'));
const ko=JSON.parse(fs.readFileSync('src/renderer/i18n/locales/ko-kr.json','utf-8'));
const missing=Object.keys(en).filter(k=>!(k in ko));
const prefixes={};
for(const k of missing){const p=k.split('.').slice(0,2).join('.');prefixes[p]=(prefixes[p]||0)+1;}
console.log(JSON.stringify(prefixes,null,1));
console.log('total',missing.length);
const koUp=JSON.parse(require('child_process').execSync('git show v2.2.4:src/renderer/i18n/locales/ko-kr.json',{maxBuffer:1e9}).toString());
const upMissing=Object.keys(koUp).filter(k=>!(k in ko));
const upExtra=Object.keys(ko).filter(k=>!(k in koUp));
console.log('ours vs upstream ko: missing',upMissing.length,JSON.stringify(upMissing.slice(0,10)),'extra',upExtra.length,JSON.stringify(upExtra.slice(0,10)));
