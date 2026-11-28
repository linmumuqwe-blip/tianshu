
const fs=require('fs');
const en=JSON.parse(fs.readFileSync('src/renderer/i18n/locales/en-us.json','utf-8'));
const ko=JSON.parse(fs.readFileSync('src/renderer/i18n/locales/ko-kr.json','utf-8'));
const missing=Object.keys(en).filter(k=>!(k in ko));
fs.writeFileSync('ko_missing.json', JSON.stringify(missing.map(k=>[k,en[k]]),null,1));
console.log('dumped',missing.length);
