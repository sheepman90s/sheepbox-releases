import {safeUrl} from './core.mjs';
const AD_HOSTS=['ravm.tv','.ravm.tv'];
const SECTIONS=['preRoll','bumper','sizzle','midRoll'];
const validNumber=value=>Number.isFinite(value)&&value>=0;
export function rokuCues(policy,media){
 const rows=policy.adBreaks??media??[];if(!Array.isArray(rows)||rows.length>200)throw Error('Roku changed its advertising schedule.');
 return [...new Set(rows.map(raw=>{
  const m=typeof raw==='string'&&/^(\d{1,3}):(\d{2}):(\d{2}(?:\.\d{1,3})?)$/.exec(raw);
  if(!m||Number(m[2])>=60||Number(m[3])>=60)throw Error('Roku changed its advertising cue format.');
  return Number(m[1])*3600+Number(m[2])*60+Number(m[3]);
 }).filter(n=>n>0))].sort((a,b)=>a-b);
}
export function rokuAdTag(policy,section,pod,{targeting:t,content:c},browser={}){
 const raw=policy[section]?.rokuExclusiveAdUrl;
 if(!safeUrl(raw,AD_HOSTS))throw Error('Roku did not provide a supported advertising endpoint.');
 let id=c.contentId??'';
 if(id.startsWith('s-')){try{const prefix=id.slice(2,id.indexOf('.'));id=btoa(prefix+'-'+atob(id.slice(id.lastIndexOf('.')+1))).replace(/=+$/,'');}catch{throw Error('Roku changed its advertising content identity.');}}
 const enc=encodeURIComponent,genre=enc((c.genres??[]).join(',')),lat=t.lat?'1':'0';
 const table={OTT_CONTENT_ID:id,OTT_ADS_APP_ID:'151908',OTT_ADS_LIMIT_TRACKING:lat,OTT_ADS_TRACKING_ID:t.duid,ROKU_ADS_3P_IFA:t.duid,OTT_CONTENT_GENRE:genre,OTT_IP:t.ip,OTT_CONTENT_TYPE:c.type,POD_NUM:String(pod),ROKU_ADS_PLATFORM_TYPE:'web',ROKU_ADS_TRACKING_ID:t.rida,ROKU_PAGE_ID:'',ROKU_ADS_IS_LAT:lat,ROKU_ADS_LIMIT_TRACKING:lat,ROKU_ADS_PROVIDER_ID:c.providerId,ROKU_ADS_APP_ID:'151908',ROKU_ADS_APP_VERSION:'SheepBox-web-preview',ROKU_ADS_LIB_VERSION:browser.imaVersion??'',ROKU_ADS_CONTENT_ID:id,ROKU_ADS_CONTENT_GENRE:genre,ROKU_ADS_CONTENT_LENGTH:String(c.lengthSec),ROKU_ADS_USER_AGENT:enc(browser.userAgent??''),ROKU_ADS_EXTERNAL_IP:t.ip,ROKU_ADS_DISPLAY_WIDTH:String(browser.width??0),ROKU_ADS_DISPLAY_HEIGHT:String(browser.height??0),ROKU_ADS_TIMESTAMP:String(browser.now??Date.now()),ROKU_ADS_KIDS_CONTENT:c.kids?'1':'0',ROKU_ADS_SERIES_ID:c.seriesId,ROKU_ADS_SEASON_ID:c.season,ROKU_ADS_CONTENT_TYPE:c.type,ROKU_ADS_CONTENT_RATING:(c.ratings??[]).join(','),ROKU_ADS_LOCALE:browser.locale??'en',ROKU_CONTENT_LANGUAGE:'',ROKU_CONTENT_SUBTITLE:''};
 let tag=raw;for(const [key,value] of Object.entries(table))tag=tag.replaceAll(key,String(value??''));
 if(!safeUrl(tag,AD_HOSTS))throw Error('Roku changed its advertising endpoint.');return tag;
}
/** Eligibility uses real foreground content time, never seek distance or ad time. */
export class RokuAdState {
 constructor(policy,media,position=0,saved={}){
  saved=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};
  this.policy=policy;this.cues=rokuCues(policy,media);this.done=new Set();this.startup=[];
  if(policy.adViewRequiredPercent!==undefined&&(!validNumber(policy.adViewRequiredPercent)||policy.adViewRequiredPercent>1))throw Error('Roku changed its advertising measurement rules.');
  this.total=validNumber(saved.total)?saved.total:0;this.since=validNumber(saved.since)?saved.since:0;this.unfinished=saved.unfinished===true;
  this.eligible('preRoll');this.eligible('midRoll');
  for(const section of SECTIONS){const tag=policy[section]?.rokuExclusiveAdUrl;if(tag&&!safeUrl(tag,AD_HOSTS))throw Error('Roku changed its advertising endpoint.');}
  if(position===0){if(policy.preRoll?.rokuExclusiveAdUrl&&this.eligible('preRoll'))this.startup.push('preRoll');for(const section of ['bumper','sizzle'])if(policy[section]?.rokuExclusiveAdUrl)this.startup.push(section);}
 }
 eligible(section){const rule=this.policy[section]??{},grace=rule.postInstallAdFreeSeconds??0,minimum=rule.minimumAdFreeContentSeconds??0;if(!validNumber(grace)||!validNumber(minimum))throw Error('Roku changed its advertising eligibility rules.');return this.total>=grace&&this.since>=minimum;}
 sample(position,clock,playing,advertising){
  if(this.baseline){const elapsed=clock-this.baseline.clock,delta=position-this.baseline.position;if(playing&&!advertising&&this.baseline.playing&&elapsed>0&&elapsed<=2000&&delta>0&&delta<=elapsed/1000*1.25+0.15){this.total+=delta;this.since+=delta;}}
  this.baseline={position,clock,playing:playing&&!advertising};
 }
 discontinuity(){this.baseline=null;}
 next(position){
  if(this.pending)return this.pending;
  if(this.startup.length)return this.pending={section:this.startup.shift(),pod:0};
  if(position<=0||!this.policy.midRoll?.rokuExclusiveAdUrl)return null;
  const cue=this.cues.findLast(c=>c<=position&&!this.done.has(c));if(cue===undefined)return null;
  this.cues.filter(c=>c<cue).forEach(c=>this.done.add(c));
  if(!this.eligible('midRoll')&&!this.unfinished){this.done.add(cue);return null;}
  return this.pending={section:'midRoll',pod:this.cues.indexOf(cue)+1,cue};
 }
 started(){this.unfinished=true;}
 progress(current,duration){if(Number.isFinite(current)&&Number.isFinite(duration)&&duration>0&&Math.ceil(current/duration*100)>=100*(this.policy.adViewRequiredPercent??1))this.unfinished=false;}
 finish(completed=false){if(!this.pending)return;if(this.pending.cue!==undefined)this.done.add(this.pending.cue);if(completed){this.unfinished=false;if(['preRoll','midRoll'].includes(this.pending.section))this.since=0;}this.pending=null;this.discontinuity();}
 snapshot(){return {total:this.total,since:this.since,unfinished:this.unfinished};}
}
export class RokuPublisherAds {
 constructor(ima,{container,video,onStatus=()=>{},onEnded=()=>{},onPlaybackBlocked=()=>{},offer,position=0,storage=globalThis.localStorage}){
  Object.assign(this,{ima,container,video,onStatus,onEnded,onPlaybackBlocked,offer,storage});this.key='sheepbox-roku-ad-watch-v1';
  let saved;try{saved=JSON.parse(storage.getItem(this.key)??'{}');}catch{saved={};}
  this.state=new RokuAdState(offer.adPolicy,offer.adBreaks,position,saved);this.blocking=true;this.started=false;this.generation=0;
  this.controls=new AbortController();this.host=document.createElement('div');this.host.className='publisher-ads';this.host.hidden=true;container.append(this.host);
  this.display=new ima.AdDisplayContainer(this.host,video);this.loader=new ima.AdsLoader(this.display);
  this.loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED,e=>this.loaded(e));
  this.loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR,()=>this.failed());
  this.observer=new ResizeObserver(()=>this.resize());this.observer.observe(container);
  for(const type of ['seeking','seeked','pause'])video.addEventListener(type,()=>this.state.discontinuity(),{signal:this.controls.signal});
  this.timer=setInterval(()=>{
   if(this.dead||!this.started)return;
   const playing=!video.paused&&!document.hidden&&!video.ended;
   this.state.sample(video.currentTime,performance.now(),playing,this.blocking);this.save();
   if(playing&&!this.blocking&&!this.state.pending&&this.state.next(video.currentTime))this.requestNext();
  },500);
 }
 save(){try{this.storage.setItem(this.key,JSON.stringify(this.state.snapshot()));}catch{/* Browsers may disallow storage; counters remain in memory for this session. */}}
 event(type,code){if(this.dead)return;this.container.dataset.adState=type;this.container.dispatchEvent(new CustomEvent('sheepbox:advertising',{detail:{type,...(code?{code}:{})}}));}
 start({autoplay=false}={}){if(this.dead||this.started)return;this.display.initialize();this.autoplay=autoplay;this.started=true;try{this.requestNext();}catch(error){this.started=false;throw error;}}
 requestNext(){
  if(this.dead)return;const next=this.state.next(this.video.currentTime);
  if(!next){this.resume();return;}
  this.generation++;this.manager?.destroy();this.manager=null;this.completed=false;this.contentPosition=this.video.currentTime;this.blocking=true;this.video.pause();this.video.controls=false;this.host.hidden=false;
  this.onStatus(next.section==='midRoll'?'Advertisement':'Connecting to Roku’s player…');this.event('REQUESTED');
  const box=this.container.getBoundingClientRect(),request=new this.ima.AdsRequest();
  request.adTagUrl=rokuAdTag(this.offer.adPolicy,next.section,next.pod,this.offer,{userAgent:navigator.userAgent,locale:navigator.language,width:Math.round(box.width),height:Math.round(box.height),imaVersion:this.ima.VERSION});
  request.linearAdSlotWidth=Math.round(box.width);request.linearAdSlotHeight=Math.round(box.height);request.nonLinearAdSlotWidth=Math.round(box.width);request.nonLinearAdSlotHeight=Math.round(box.height/3);
  request.setAdWillAutoPlay?.(this.autoplay===true);request.setAdWillPlayMuted?.(this.video.muted);
  this.loader.requestAds(request);
 }
 loaded(event){
  if(this.dead)return;const generation=this.generation;
  try{
   const settings=new this.ima.AdsRenderingSettings();settings.restoreCustomPlaybackStateOnAdBreakComplete=true;settings.bitrate=this.offer.adPolicy.adUpperBitrateLimitKbps??6000;
   const manager=event.getAdsManager(this.video,settings);this.manager=manager;const types=this.ima.AdEvent.Type;
   const listen=(type,fn)=>{if(type)manager.addEventListener(type,e=>{if(!this.dead&&generation===this.generation)fn(e);});};
   manager.addEventListener(this.ima.AdErrorEvent.Type.AD_ERROR,()=>{if(generation===this.generation)this.failed();});
   listen(types.CONTENT_PAUSE_REQUESTED,()=>{this.blocking=true;this.video.pause();this.video.controls=false;this.host.hidden=false;this.event('CONTENT_PAUSE_REQUESTED');});
   listen(types.STARTED,e=>{this.state.started();this.save();this.onStatus('Advertisement');this.event('STARTED');if(e.getAd()?.isLinear()===false){this.blocking=false;this.video.controls=true;this.video.play().catch(()=>this.onStatus('Ready — press Play to continue.'));}});
   listen(types.AD_PROGRESS,e=>{const p=e.getAdData();this.state.progress(p.currentTime,p.duration);this.save();});
   listen(types.COMPLETE,()=>{this.completed=true;this.event('COMPLETED');});
   listen(types.CONTENT_RESUME_REQUESTED,()=>{this.event('CONTENT_RESUME_REQUESTED');this.finishBreak(this.completed);});
   listen(types.ALL_ADS_COMPLETED,()=>{this.event('ALL_ADS_COMPLETED');if(this.state.pending)this.finishBreak(this.completed);});
   const box=this.container.getBoundingClientRect();manager.init(Math.round(box.width),Math.round(box.height),this.ima.ViewMode.NORMAL);manager.start();
  }catch{this.failed();}
 }
 finishBreak(completed){this.generation++;this.state.finish(completed);this.save();this.host.hidden=true;this.requestNext();}
 failed(){if(this.dead)return;this.event('AD_ERROR');this.manager?.destroy();this.manager=null;this.finishBreak(false);}
 resume(){if(this.dead)return;this.blocking=false;this.host.hidden=true;this.video.controls=true;this.state.discontinuity();this.video.play().catch(()=>{this.onStatus('Ready — press Play to continue.');this.onPlaybackBlocked();});}
 ended(){if(this.dead||this.blocking)return;this.loader.contentComplete();this.onEnded();}
 resize(){if(this.dead||!this.manager)return;const box=this.container.getBoundingClientRect();this.manager.resize(Math.round(box.width),Math.round(box.height),document.fullscreenElement?this.ima.ViewMode.FULLSCREEN:this.ima.ViewMode.NORMAL);}
 destroy(){if(this.dead)return;this.dead=true;this.save();clearInterval(this.timer);this.controls.abort();this.observer.disconnect();this.manager?.destroy();this.loader.destroy();this.display.destroy();this.host.remove();}
}
