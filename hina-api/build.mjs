import {cp,mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
await cp('ui','public',{recursive:true});
for (const dir of ['games','ota']) await mkdir('public/'+dir,{recursive:true});
for (const name of ['priority','character-panel','item-detail','wow-ko','character-analysis','market-data','cooldown-trends','cooldown-chart',
  'bis-panel','bis-analysis','gear-market','forever-bis','profit']) {
  await copyFile('../games/'+name+'.js','public/games/'+name+'.js');
}
await copyFile('../games/wow-panel.css','public/games/wow-panel.css');
await copyFile('../ota/location.js','public/ota/location.js');
