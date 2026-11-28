
const fs=require('fs');
const dir='src/main/i18n/locales/';
const add={
  'dialog.migration_database_unavailable.message': 'Tianshu가 로컬 데이터베이스에 접근할 수 없습니다.',
  'dialog.workspace_root.confirm': '이 폴더 사용',
  'dialog.workspace_root.title': 'Tianshu 작업 폴더 선택(세션 파일이 여기에 저장됩니다)',
  'tray.show_desktop_pet': '데스크톱 펫'
};
const path=dir+'ko-kr.json';
const ko=JSON.parse(fs.readFileSync(path,'utf-8'));
for(const [k,v] of Object.entries(add)) ko[k]=v;
const sorted={};
Object.keys(ko).sort((a,b)=>(a>b?1:a<b?-1:0)).forEach(k=>{sorted[k]=ko[k]});
fs.writeFileSync(path, JSON.stringify(sorted,null,2)+'\n');
console.log('main ko-kr now', Object.keys(sorted).length);
