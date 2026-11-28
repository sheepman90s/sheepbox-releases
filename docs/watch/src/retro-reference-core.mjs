import {safeUrl,plainText} from './core.mjs';
const REFERENCE='https://www.backwhentv.com';
const HOSTS=['archive.org','.archive.org','backwhen.stream','www.backwhentv.com','backwhentv.com'];
export const SHEEPBOX_BUMPER_ROOT='https://sheepbox-roku-guest-preview.aj-2e2.workers.dev/assets/retro-bumpers/';
export function sheepBoxBumperUrl(value){return typeof value==='string'&&value.startsWith(SHEEPBOX_BUMPER_ROOT)&&/^sheepbox-(?:2|5|10|15|30)\.mp4$/.test(value.slice(SHEEPBOX_BUMPER_ROOT.length));}
export function referenceMediaUrl(value){const url=safeUrl(value,HOSTS);if(!url&&!sheepBoxBumperUrl(value))throw Error('The source returned an unsupported media address.');return value;}
function archiveIdentity(raw){
 const u=new URL(raw);if(u.hostname!=='archive.org'&&!u.hostname.endsWith('.archive.org'))return null;
 const m=/\/(?:download|items)\/([^/]+)\/(.+)$/.exec(u.pathname);if(!m)return null;
 return {item:decodeURIComponent(m[1]),file:decodeURIComponent(m[2])};
}
export function referenceSource(raw){
 const u=new URL(referenceMediaUrl(raw)),asset=archiveIdentity(raw);
 if(sheepBoxBumperUrl(raw))return {provider:'sheepbox',label:'SheepBox',url:'https://sheepman90s.github.io/sheepbox-releases/',mediaHost:u.hostname};
 return asset?{provider:'archive',label:'Internet Archive',url:'https://archive.org/details/'+encodeURIComponent(asset.item),mediaHost:u.hostname}:
  {provider:'backwhen',label:'SheepBox Retro TV',url:u.origin+u.pathname,mediaHost:u.hostname};
}
// Opt-in for new clients. Published RC4 cannot parse our new media host.
// Leave programme files, paid spots, trivia and publisher SSAI untouched.
export function brandReferenceCatalog(catalog){
 let replacements=0;
 const channels=catalog.channels.map(c=>({...c,programs:c.programs.map(p=>{const segments=p.segments.map(s=>{
  if(!s.url.includes('/clips/stinger-')&&!s.url.includes('/clips/donate-'))return s;
  const u=new URL(s.url);if(!['backwhen.stream','www.backwhentv.com','backwhentv.com'].includes(u.hostname))return s;
  const match=/^\/clips\/(?:stinger-(2|5|10|15|30)|(?:stinger-)?donate-(15|30))\.mp4$/.exec(u.pathname);if(!match)return s;
  const url=SHEEPBOX_BUMPER_ROOT+'sheepbox-'+(match[1]||match[2])+'.mp4';replacements++;return {...s,url,source:referenceSource(url)};
 });const direct=p.segments.length===1&&p.url===p.segments[0].url&&segments[0].url!==p.url;
 return {...p,segments,...(direct?{url:segments[0].url,source:segments[0].source}:{})};})}));
 return {...catalog,channels,branding:{houseBumpers:'SheepBox',replacements}};
}
export function referenceClips(data){
 if(!Array.isArray(data?.clips)||data.clips.length>10000)throw Error('The source commercial catalogue could not load.');
 return data.clips.map(c=>{
  if(!/^[a-z0-9_-]+$/i.test(c.id??'')||!Number.isFinite(c.dur)||c.dur<=0||c.dur>3600||typeof c.file!=='string'||c.file.startsWith('/')||c.file.split('/').includes('..')||!['stinger','trivia','donate','sponsor','sponsored','schoolhouse','psa','pad'].includes(c.type))throw Error('The source commercial catalogue changed.');
  return {id:c.id,type:c.type,duration:c.dur,url:referenceMediaUrl(new URL('/clips/'+c.file,REFERENCE).href)};
 });
}
// FNV-1a seed and Mulberry32 are standard deterministic algorithms. The source
// feed uses the original station identity and break time to select its clips.
function randomFor(seed){
 let state=2166136261;for(const ch of seed)state=Math.imul(state^ch.charCodeAt(0),16777619)>>>0;
 return ()=>{state=(state+0x6d2b79f5)|0;let n=Math.imul(state^(state>>>15),state|1);n^=n+Math.imul(n^(n>>>7),n|61);return ((n^(n>>>14))>>>0)/4294967296;};
}
export function referencePod(id,start,duration,clips){
 const random=randomFor(id+':'+Math.round(start)),pool=type=>clips.filter(c=>c.type===type),pick=list=>list.length?list[Math.floor(random()*list.length)]:null;
 const paid=pool('sponsored'),house=pool('sponsor');
 const spots=[pick(paid.length?paid:house),pick(pool('trivia')),paid.length&&random()<0.5?pick(house):pick(pool('donate'))].filter(Boolean);
 let remaining=duration-spots.reduce((n,c)=>n+c.duration,0);const lead=[];
 for(const clip of pool('stinger').sort((a,b)=>b.duration-a.duration))while(remaining>=clip.duration-0.01&&remaining>=2&&lead.length<4){lead.push(clip);remaining-=clip.duration;}
 return [...lead,...spots];
}
function program(row,channel,clips){
 const start=Number(row.s)*1000,end=Number(row.e)*1000,duration=Number(row.d);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<=start||!Number.isFinite(duration)||duration<=0||duration>604800||Math.abs((end-start)/1000-duration)>1.1||!row.t)throw Error('The source program times changed.');
 const url=referenceMediaUrl(row.u),commercial=row.a===1||row.a===true;let fallbackUrl='';
 if(row.f){try{const a=archiveIdentity(url),b=archiveIdentity(referenceMediaUrl(row.f));if(a&&b&&a.item===b.item&&a.file===b.file)fallbackUrl=row.f;}catch{/* Never invent a different file as fallback. */}}
 let segments=[{start,end,url,source:referenceSource(url)}];
 if(commercial&&!row.direct&&!/donate-|\/breaks\//.test(url)){
  if(!clips.length)throw Error('The source commercial schedule is unavailable.');
  const pod=referencePod(channel,row.s,duration,clips);if(!pod.length)throw Error('The source commercial schedule is empty.');
  let cursor=start;segments=[];
  for(const [i,c] of pod.entries()){
   if(cursor>=end)break;const stop=i===pod.length-1?end:Math.min(end,cursor+c.duration*1000);
   segments.push({start:cursor,end:stop,url:c.url,source:referenceSource(c.url)});cursor=stop;
  }
 }
 return {id:channel+':'+start,title:plainText(row.t),start,end,duration,commercial,url,fallbackUrl,source:referenceSource(url),segments};
}
export function referenceGuide(channel,now=Date.now(),horizon=43200000){return (channel.programs??[]).filter(p=>p.end>now&&p.start<now+horizon);}
export function referenceCovers(channel,now=Date.now(),horizon=43200000){let end=now;for(const p of referenceGuide(channel,now,horizon)){if(p.start>end+1000)return false;end=Math.max(end,p.end);if(end>=now+horizon)return true;}return false;}
export function referenceSlot(channel,now=Date.now()){
 const item=(channel.programs??[]).find(p=>p.start<=now&&p.end>now);if(!item)return null;
 const segment=item.segments.find(s=>s.start<=now&&s.end>now);return segment?{item,segment,start:segment.start,end:segment.end}:null;
}
export function buildReferenceCatalog(lineup,schedules,commercials,names,now=Date.now()){
 if(!Array.isArray(lineup?.channels)||!schedules?.schedules||!Array.isArray(names?.channels))throw Error('The source lineup could not load.');
 const map=new Map(names.channels.map(c=>[c.referenceId,c])),clips=referenceClips(commercials),seen=new Set(),missingNames=[];let nextNumber=Math.max(180,...names.channels.map(c=>Number(c.number)||0))+1;
 const rows=lineup.channels.filter(c=>c.kind!=='board').sort((a,b)=>a.num-b.num);
 const channels=rows.map((c,index)=>{
  if(!/^[a-z0-9][a-z0-9-]{1,79}$/.test(c.id??'')||seen.has(c.id)||!['ia','weather','pluto'].includes(c.kind))throw Error('The source lineup contains an unsupported station.');seen.add(c.id);
  const named=map.get(c.id);if(!named)missingNames.push(c.id);
  const name=named?.name??'New Signal '+(index+1),programs=(schedules.schedules[c.id]?.items??[]).map(p=>program(p,c.id,clips)).sort((a,b)=>a.start-b.start);
  if(c.kind==='pluto'&&!/^[a-f0-9]{24}$/.test(c.pluto??''))throw Error('The source Pluto identity changed.');
  const number=named?(Number.isInteger(named.number)?named.number:index+1):nextNumber++;
  return {id:'ref-'+c.id,referenceId:c.id,referenceNumber:c.num,number,name,category:plainText(c.cat||'Retro TV'),kind:c.kind,plutoId:c.kind==='pluto'?c.pluto:null,programs,
   source:c.kind==='pluto'?{provider:'pluto',label:'Pluto TV',url:'https://pluto.tv/us/live-tv/'+c.pluto}:c.kind==='weather'?{provider:'backwhen',label:'SheepBox Retro TV weather + Archive music',url:REFERENCE+'/tv/'}:{provider:'archive',label:'Internet Archive / SheepBox Retro TV',url:REFERENCE+'/tv/'}};
 });
 const missingSchedules=channels.filter(c=>c.kind!=='pluto'&&!referenceSlot(c,now)).map(c=>c.referenceId);
 const shortGuides=channels.filter(c=>c.kind!=='pluto'&&!referenceCovers(c,now)).map(c=>c.referenceId);
 return {schema:2,fetchedAt:now,validUntil:Number(schedules.valid_until)*1000,reference:REFERENCE+'/tv/',channels,coverage:{referenceChannels:rows.length,omittedCommunityBoard:lineup.channels.length-rows.length,missingNames,missingSchedules,shortGuides,metadataComplete:!missingNames.length&&!missingSchedules.length&&!shortGuides.length,plutoChannels:channels.filter(c=>c.kind==='pluto').length,playbackVerified:false}};
}
