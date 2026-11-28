
const fs=require('fs'),path=require('path');
const root=process.cwd();
let broken=[],checked=0;
function walk(dir,depth){
  if(depth>6)return;
  let ents;
  try{ents=fs.readdirSync(dir,{withFileTypes:true})}catch(e){return}
  for(const e of ents){
    const p=path.join(dir,e.name);
    if(e.isSymbolicLink()){
      checked++;
      try{ fs.statSync(p) }catch(err){ broken.push(p) }
    } else if(e.isDirectory()){
      if(e.name==='.git')continue;
      walk(p,depth+1);
    }
  }
}
walk(path.join(root,'node_modules'),0);
console.log('checked',checked,'broken',broken.length);
console.log(broken.slice(0,60).join('\n'));
