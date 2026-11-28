
const fs=require('fs');
const keys=['pet.chat.title','pet.menu.open_main','pet.chat.system_prompt','settings.desktopPet.auto_launch_hint','settings.desktopPet.pet_name_placeholder','settings.desktopPet.pet_whale','trace.console.label'];
for(const loc of ['zh-cn','zh-tw','ja-jp','ko-kr','ru-ru','th-th']){
  const o=JSON.parse(fs.readFileSync('src/renderer/i18n/locales/'+loc+'.json','utf-8'));
  console.log(loc, keys.map(k=>k+': '+JSON.stringify(o[k]||null)).join(' | '));
}
