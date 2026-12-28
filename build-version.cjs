const fs=require('node:fs'), crypto=require('node:crypto');
process.chdir(__dirname);
const [version,notes='']=process.argv.slice(2);
if(!/^[1-9]\d{0,5}(\.\d{1,4}){0,2}$/.test(version)||notes.length>600)throw Error('node build-version.cjs 125 "Nội dung cập nhật"');
const source=fs.readFileSync('index.html','utf8'), tag=/(id="releaseVersion">v)[0-9.]+</;
if(!tag.test(source))throw Error('Thiếu releaseVersion');
fs.writeFileSync('index.html',source.replace(tag,(_,prefix)=>prefix+version+'<').replace(/const bootVersion='[0-9.]+';/, "const bootVersion='"+version+"';"));
const files={};
function scan(name){
  if(!/^[\w./-]+$/.test(name)||name.includes('..')||fs.lstatSync(name).isSymbolicLink())throw Error(name);
  if(fs.statSync(name).isDirectory())return fs.readdirSync(name).sort().forEach(child=>scan(name+'/'+child));
  files[name]=crypto.createHash('sha256').update(fs.readFileSync(name)).digest('hex');
}
['index.html','updates.js','icon.svg','manifest.webmanifest','apps','assets'].forEach(scan);
fs.writeFileSync('version.json',JSON.stringify({version,notes,files},null,2)+'\n');
fs.copyFileSync('version.json','release.json');
console.log('DrDTT v'+version,Object.keys(files).length);
