import {archiveLicense} from './core.mjs';
export {renderReferenceRetro as renderRetro} from './retro-reference.mjs';
export function retroHash(value){let hash=2166136261;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);return hash>>>0;}
export const retroSafeFile=value=>typeof value==='string'&&value.length>0&&value.length<1000&&!value.startsWith('/')&&!/[\\\u0000-\u001f]/.test(value)&&!value.split('/').includes('..');
export function retroYear(value){const values=Array.isArray(value)?value:[value],years=values.map(v=>[...String(v??'').matchAll(/(?<!\d)\d{4}(?!\d)/g)].map(m=>m[0]));return years.length&&years.every(rows=>rows.length&&rows.every(v=>Number(v)>=1800&&Number(v)<2000))?years[0][0]:'';}
export function retroCatalog(data){
 if(data.schema!==1||data.mediaVerified!==true||!Number.isSafeInteger(data.epoch)||!Array.isArray(data.programs)||!Array.isArray(data.channels))throw Error('The Retro TV lineup needs a verified catalog.');
 const programs=new Map();
 for(const row of data.programs){
  if(!/^retro-[a-f0-9]{24}$/.test(row.id)||programs.has(row.id)||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(row.sourceId)||!retroSafeFile(row.file)||!archiveLicense(row.license)||!Number.isSafeInteger(row.duration)||row.duration<10||row.duration>14400||!row.title)throw Error('Invalid Retro TV program.');
  programs.set(row.id,row);
 }
 const seen=new Set();const channels=data.channels.map(channel=>{
  if(!/^[a-z][a-z0-9-]{0,39}$/.test(channel.id)||seen.has(channel.id)||!channel.name||!channel.programs?.length||new Set(channel.programs).size!==channel.programs.length)throw Error('Invalid Retro TV channel.');seen.add(channel.id);
  const lineup=channel.programs.map(id=>{const p=programs.get(id);if(!p)throw Error('Missing Retro TV program.');return p;});
  lineup.sort(channel.id==='soaps'?(a,b)=>compare(a.year+' '+a.title+' '+a.id,b.year+' '+b.title+' '+b.id):(a,b)=>retroHash(channel.id+'\n'+a.id)-retroHash(channel.id+'\n'+b.id)||compare(a.id,b.id));
  return {...channel,lineup,cycle:lineup.reduce((sum,p)=>sum+p.duration*1000,0)};
 });
 if(!channels.length)throw Error('The Retro TV lineup is empty.');
 return {...data,channels,programs};
}
const compare=(a,b)=>a<b?-1:a>b?1:0;
export function retroSchedule(catalog,channel,now=Date.now(),count=3){
 if(!channel?.lineup?.length||!Number.isSafeInteger(now)||!Number.isInteger(count)||count<1||count>100)throw Error('Invalid Retro TV schedule request.');
 const elapsed=((now-catalog.epoch*1000)%channel.cycle+channel.cycle)%channel.cycle;
 let index=0,acc=0;while(acc+channel.lineup[index].duration*1000<=elapsed){acc+=channel.lineup[index++].duration*1000;}
 let start=now-(elapsed-acc);
 return Array.from({length:count},(_,i)=>{const item=channel.lineup[(index+i)%channel.lineup.length],end=start+item.duration*1000;const entry={item,start,end};start=end;return entry;});
}
export function retroMedia(program,data){
 if(data.is_dark||data.is_restricted||['true','1',true,1].includes(data.metadata?.access_restricted)||!archiveLicense(data.metadata?.licenseurl)||!retroYear(data.metadata?.year??data.metadata?.date))throw Error('This program is no longer offered with the vintage metadata and public licence used for this lineup. Try another channel.');
 const file=data.files?.find(f=>f.name===program.file);
 if(!file||['true','1',true,1].includes(file.private)||!retroSafeFile(file.name))throw Error('This program’s video is unavailable. Try another channel.');
 if(Math.abs(Number(file.length)-program.duration)>2||!Number.isFinite(Number(file.length)))throw Error('This program’s length has changed. The lineup needs a refresh.');
 return 'https://archive.org/download/'+encodeURIComponent(program.sourceId)+'/'+program.file.split('/').map(encodeURIComponent).join('/');
}
