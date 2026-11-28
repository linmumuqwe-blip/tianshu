
const fs=require('fs');
const dir='src/main/i18n/locales/';
const en=JSON.parse(fs.readFileSync(dir+'en-us.json','utf-8'));
const zh=JSON.parse(fs.readFileSync(dir+'zh-cn.json','utf-8'));
const keys=['dialog.migration_database_unavailable.message','dialog.workspace_root.confirm','dialog.workspace_root.title','tray.show_desktop_pet'];
for(const k of keys) console.log(k, '| en:', JSON.stringify(en[k]), '| zh-cn:', JSON.stringify(zh[k]));
