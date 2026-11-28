import {escapeHtml as e} from './core.mjs';
import {WebPlayer} from './player.mjs';
import {retroPlayback} from './retro-playback.mjs';
import {referenceGuide,referenceSlot,referenceMediaUrl} from './retro-reference-core.mjs';
import {loadKnightRider} from './knight-rider.mjs';
import {showChannelRequest} from './channel-requests.mjs';
import {rokuMusicChannel,rokuMusicOffer} from './roku-music.mjs';
import {loadLocalWeather,mountWeatherDisplay,unavailableWeather,savedWeatherArea,showWeatherLocation,clearWeatherCache} from './retro-weather.mjs';
import {WEATHER_MUSIC_CREDITS,shuffledWeatherJazz} from './retro-weather-music.mjs';
import {NEWS_CHANNEL, NEWS_TITLE, loadNewsGuide, playLiveNews, useSheepBoxNews} from './retro-news.mjs';
const API='https://sheepbox-roku-guest-preview.aj-2e2.workers.dev';
const stations=[
 {id:'ref-ia-retro-weather',number:1,name:'Forecast FM',category:'Weather',kind:'weather',source:{label:'National Weather Service',url:'https://www.weather.gov/'}},
 {id:NEWS_CHANNEL,number:2,name:'The News Reel',category:'News',kind:'news'},
 {id:'knight-rider',number:180,name:'Knight Rider',category:'Bonus · full episodes',kind:'roku',source:{label:'The Roku Channel',url:'https://app.roku.com/details/9337fca0badc5241b139cd287739fb13'}},
];
export function referenceStationCatalog(data){
 if(data&&(data.schema!==2||!Array.isArray(data.channels)||!data.channels.length))throw Error('The channel guide is unavailable.');
 const incoming=new Map((data?.channels??[]).map(row=>[row.id,row]));
 const independent=stations.map(station=>({...incoming.get(station.id),...station,programs:[]}));
 const channels=(data?.channels??[]).filter(row=>!stations.some(station=>station.id===row.id||station.number===row.number));
 return useSheepBoxNews({...data,channels:[...channels,...independent].sort((a,b)=>a.number-b.number)});
}
export function selectReferenceChannel(catalog,id){
 return catalog.channels.find(channel=>channel.id===id)??catalog.channels[0];
}
async function request(path,{signal,body,onResponse}={}){
 const r=await fetch(API+path,{method:body?'POST':'GET',credentials:'omit',cache:'no-store',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(45000)]):AbortSignal.timeout(45000)});
 if(!r.ok)throw Error(r.status===451?'This source is unavailable in your region.':r.status===429?'Please wait a minute and retry.':'The program source could not load. Retry or open its website.');
 onResponse?.();
 return r.json();
}
export async function renderReferenceRetro(container,{signal,selected='',onSelect=()=>{}}){
 if(selected==='weather')selected=stations[0].id;
 if(selected==='news')selected=NEWS_CHANNEL;
 let catalog=referenceStationCatalog();
 const direct=stations.some(row=>row.id===selected);
 if(!direct){
  container.innerHTML=`<section class="retro-tuner" aria-labelledby="retro-tuner-title">
    <div class="retro-tuner-set">
      <div class="retro-tuner-screen">
        <img class="retro-tuner-mascot" src="./assets/mascot.png" width="256" height="256" alt="">
        <div class="retro-tuner-copy">
          <h1 id="retro-tuner-title">Retro TV</h1>
          <p role="status">Connecting to the 12-hour guide…</p>
          <div class="retro-tuner-progress" role="progressbar" aria-label="Loading Retro TV"></div>
          <a class="retro-tuner-home" href="#home">← Home</a>
        </div>
      </div>
      <div class="retro-tuner-controls" aria-hidden="true"><span></span><span></span></div>
    </div>
  </section>`;
  const loadingMessage=container.querySelector('.retro-tuner [role="status"]');
  try{
   catalog=referenceStationCatalog(await request('/v2/retro',{signal,onResponse:()=>{
    if(!signal.aborted)loadingMessage.textContent='Loading channel listings…';
   }}));
  }
  catch{if(signal.aborted)return;}
 }
 if(signal.aborted)return;
 const music=rokuMusicChannel;
 const liveSource=c=>music(c)?{label:'Roku · '+music(c).title,url:'https://app.roku.com/watch/'+music(c).sourceId}:c.source;
 let channel=selectReferenceChannel(catalog,selected),player,playback,loading,current,knight,generation=0,query='',category='',digits='',digitTimer,refreshing=false,plutoGuideError='',musicGuideError='',knightError='',fallbackKey='',knightStarted=false;
 let weatherDisplay,weatherOverride=savedWeatherArea(),newsPrograms=[];
 const clock=ms=>new Date(ms).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}),get=id=>container.querySelector('#retro-'+id);
 const status=text=>{if(!signal.aborted)get('status').textContent=text;};
 container.innerHTML=`<section class="retro-tv"><header class="retro-header"><div><span class="eyebrow">SHEEPBOX CHANNELS</span><h1>Retro TV</h1><p>One more channel before bed.</p></div><button class="button ghost" data-retro="request">Request a channel</button><a class="button ghost" href="#home">Home</a><time id="retro-clock"></time></header><div class="retro-top"><div><div id="retro-video" class="player-surface retro-video" tabindex="0" aria-label="Retro TV player. Up and Down change channel."></div><div class="retro-controls"><button class="button secondary" data-retro="previous">‹ Channel</button><button class="button secondary" data-retro="next">Channel ›</button><button class="button" data-retro="live">Tune to now</button><button class="button ghost" data-retro="full">Full screen</button></div></div><div class="retro-info"><span class="eyebrow" id="retro-channel"></span><h2 id="retro-title"></h2><p id="retro-time"></p><p id="retro-description"></p><p id="retro-status" role="status" aria-live="polite"></p><div class="button-row"><button class="button" id="retro-play" data-retro="play" hidden>Play video</button><button class="button secondary" data-retro="retry">Retry video</button><a id="retro-source" class="button ghost" target="_blank" rel="noopener noreferrer">Source & credits ↗</a><a id="retro-stream" class="button ghost" target="_blank" rel="noopener noreferrer">Stream source ↗</a></div><p id="retro-provenance" class="retro-note"></p><p class="retro-note">Independent SheepBox channel names. Programming follows the <a href="${API}/v2/retro" target="_blank" rel="noopener noreferrer">SheepBox Retro TV feed</a>. Original media links are provided. Matching music channels use official Roku feeds. Source availability can change.</p><p id="retro-coverage" class="retro-note"></p></div></div><div class="retro-filters"><label>Find a channel or show <input id="retro-search" type="search" placeholder="Channel, show or number"></label><label>Browse <select id="retro-category"><option value="">All channels</option>${[...new Set(catalog.channels.map(c=>c.category))].map(c=>`<option>${e(c)}</option>`).join('')}</select></label><span>12-hour guide · Scroll each row for more</span></div><div class="retro-guide" role="region" aria-label="Retro TV channel guide"><table><thead><tr><th>Channel</th><th colspan="3">On now and the next 12 hours →</th></tr></thead><tbody id="retro-rows"></tbody></table></div><p id="retro-empty" hidden>No matching channels or shows.</p><p class="retro-note">Times use your local clock. Archive and recorded commercial slots follow the source schedule. Channel180 uses your saved episode queue; its estimated times exclude Roku ads.</p></section>`;
 function guide(){
  const now=Date.now();get('clock').textContent=clock(now);
  const focus=get('rows').contains(document.activeElement)?document.activeElement.dataset.retroChannel:null;
  const rows=catalog.channels.filter(c=>(!category||c.category===category)&&(!query||(c.number+' '+c.name+' '+c.category+' '+(c.kind==='news'?newsPrograms:c.programs).map(p=>p.title).join(' ')).toLowerCase().includes(query)));
  get('empty').hidden=!!rows.length;
  get('rows').innerHTML=rows.map(c=>{
   const slots=c.kind==='weather'?[{title:'Local forecast · Jazz',live:'Live · Local weather'}]
    :c.kind==='news'?(newsPrograms.some(p=>p.end>now)?referenceGuide({programs:newsPrograms},now):[{title:NEWS_TITLE,live:'Live · BBC News'}])
    :c.kind==='roku'&&knight?knight.queue.guide().map(p=>({title:`S${p.episode.seasonNumber} E${p.episode.episodeNumber} · ${p.episode.title}`,start:now+p.start*1000,end:now+p.end*1000,estimated:true})):referenceGuide(c,now);
   const missing=c.kind==='roku'?(knightError||'Loading the next 12 hours…'):music(c)?(musicGuideError||'Loading Roku’s current guide…'):c.kind==='pluto'?(plutoGuideError||'Loading the current Pluto guide…'):'The source guide is unavailable. Retry shortly.';
   return `<tr class="${c.id===channel.id?'selected':''}"><th><button data-retro-channel="${e(c.id)}" aria-pressed="${c.id===channel.id}"><b>${String(c.number).padStart(2,'0')}</b> ${e(c.name)}<small>${e(c.category)} · ${music(c)?'Roku':c.kind==='pluto'?'Pluto TV':c.kind==='roku'?'Roku':c.kind==='news'?'BBC News':'SheepBox Retro TV'}</small></button></th><td colspan="3"><div class="knight-guide-slots" tabindex="0" aria-label="${e(c.name)}: upcoming programs">${slots.length?slots.map((p,i)=>`<div><time>${p.live?p.live:`${i===0&&p.start<=now?'On now · ':''}${clock(p.start)}–${clock(p.end)}${p.estimated?' est.':''}`}</time><strong>${e(p.title)}</strong>${!p.live&&i===0&&p.start<=now?`<progress value="${now-p.start}" max="${p.end-p.start}" aria-label="Program progress"></progress>`:''}</div>`).join(''):`<div>${e(missing)}</div>`}</div></td></tr>`;
  }).join('');
  if(focus)[...get('rows').querySelectorAll('button')].find(b=>b.dataset.retroChannel===focus)?.focus({preventScroll:true});
  if(knight)knight.save();
  const coverage=catalog.coverage;
  get('coverage').textContent=!coverage?'Forecast FM, BBC News and Knight Rider use their own sources while the rest of the guide loads.'
   :coverage.metadataComplete?`${catalog.channels.length} channels. Recorded stations cover at least 12 hours. Pluto availability can vary.`
   :`Source feed coverage: ${coverage.missingSchedules.length} station(s) have no current program, ${coverage.shortGuides.length} have less than 12 hours, ${coverage.missingNames.length} await names.`;
  if(coverage)get('coverage').textContent+=' Matching music channels use Roku’s own listings and advertising policy.';
  if(music(channel)&&player)musicInfo();
  if(channel.kind==='news')newsInfo();
 }
 function newsInfo(){
  const now=Date.now(),program=newsPrograms.find(p=>p.start<=now&&p.end>now);
  get('title').textContent=program?.title??NEWS_TITLE;
  get('time').textContent=program?clock(program.start)+'–'+clock(program.end)+' · BBC News':'Live · BBC News';
  get('description').textContent=program?.description||'Live news coverage and reporting from BBC News.';
  get('source').href=channel.source.url;get('source').textContent=channel.source.label+' ↗';
  get('stream').hidden=true;get('provenance').textContent='Programming: BBC News · Live feed: Xumo Play';
 }
 function updateNewsGuide(){
  loadNewsGuide(signal).then(programs=>{if(!signal.aborted&&programs.length){newsPrograms=programs;guide();}}).catch(()=>{});
 }
 function musicInfo(){
  const p=channel.programs.find(p=>p.start<=Date.now()&&p.end>Date.now()),selected=music(channel);if(!selected)return;
  get('title').textContent=p?.title??selected.title;get('time').textContent=p?clock(p.start)+'–'+clock(p.end):'Live via Roku';get('description').textContent=p?.description||'Roku’s official '+selected.title+' feed. Programming and advertising may differ from Pluto.';
  sources(liveSource(channel));get('provenance').textContent='Source: The Roku Channel · '+selected.title+' · Roku program schedule';
 }
 function sources(source,mediaUrl){
  const label=source.label.replace(/BackWhen(?: TV)?/gi,'SheepBox Retro TV');
  const host=['backwhen.stream','backwhentv.com','www.backwhentv.com'].includes(source.mediaHost)?'':source.mediaHost;
  get('source').href=source.url;get('source').textContent=label+' ↗';
  get('stream').href=mediaUrl?new URL(mediaUrl).origin+new URL(mediaUrl).pathname:source.url;
  get('stream').hidden=!mediaUrl;get('provenance').textContent='Video source: '+label+(host?' · '+host:'')+' · Programming: SheepBox Retro TV feed';
 }
 function stop(){generation++;loading?.abort();weatherDisplay?.destroy();weatherDisplay=null;playback?.stop();playback=null;player?.stop();player=null;current=null;get('play').hidden=true;get('weather-location').hidden=true;get('weather-source').hidden=true;}
 const knightPromise=loadKnightRider({signal}).then(k=>{if(!signal.aborted){knight=k;guide();}return k;}).catch(error=>{knightError=error.message;if(!signal.aborted)guide();return null;});
 async function tune(force=false,useFallback=false){
  const now=Date.now(),slot=channel.kind==='ia'?referenceSlot(channel,now):null;
  if(!force&&((player&&['roku','pluto','weather','news'].includes(channel.kind))||(slot&&current?.item.id===slot.item.id&&current.start===slot.start&&current.segment.url===slot.segment.url)))return;
  stop();const own=generation,chosen=channel;loading=new AbortController();const active=()=>own===generation&&!signal.aborted;
  current=slot;get('channel').textContent=`CHANNEL ${String(channel.number).padStart(2,'0')} · ${channel.name}`;onSelect(channel.id);guide();
  const retry=container.querySelector('[data-retro="retry"]');retry.hidden=chosen.kind==='news';
  try{
   if(chosen.kind==='news'){
    const surface=get('video'),failed=()=>{if(active()){retry.hidden=false;status('BBC News could not start. Retry or open Xumo Play.');}};
    const mutedStatus='Live · Select the picture to enable sound.';
    let muted=false;
    status('Tuning to BBC News…');
    player=new WebPlayer(surface,{onStatus:(text,type)=>{if(!active())return;if(type==='error')failed();else status(muted&&text==='Live now'?mutedStatus:text);}});
    try{await playLiveNews(player,{surface,signal:loading.signal,onMuted:value=>{
     muted=value;if(active())status(muted?mutedStatus:'Live now');
    }});}catch(error){if(error.name!=='AbortError')failed();}
    return;
   }
   if(chosen.kind==='weather'){
    let tracks=shuffledWeatherJazz(),index=0;const track=()=>tracks[index];
    get('title').textContent='Local weather';get('time').textContent='Live · Shuffled instrumental jazz';get('description').textContent='Determining your local forecast…';get('source').href=WEATHER_MUSIC_CREDITS;get('source').textContent='Jazz source & credits ↗';get('stream').href=track().url;get('stream').hidden=false;
    const advance=()=>{if(!active())return;const last=track().id;if(++index>=tracks.length){tracks=shuffledWeatherJazz(last);index=0;}player.video.setAttribute('aria-label',track().title+' — Kevin MacLeod');get('stream').href=track().url;player.video.src=track().url;player.video.load();player.video.play().catch(()=>{if(active()){get('play').hidden=false;status('Press Play to hear the jazz.');}});};
    player=new WebPlayer(get('video'),{onStatus:text=>{if(active())status(text);},onEnded:advance});await player.open({kind:'video',url:track().url,live:true},{title:track().title+' — Kevin MacLeod'});if(!active())return;
    weather(own,track().title);get('play').hidden=false;try{await player.video.play();if(active())get('play').hidden=true;}catch{if(active())status('Ready — press Play to hear the jazz.');}return;
   }
   if(chosen.kind==='roku'){
    const k=knight??await knightPromise;if(!active())return;if(!k)throw Error(knightError||'Knight Rider could not load.');
    const episode=k.queue.current();get('title').textContent=`S${episode.seasonNumber} E${episode.episodeNumber} · ${episode.title}`;get('time').textContent='Your saved episode order · At least 12 hours planned';get('description').textContent=episode.description??'';sources({label:'The Roku Channel',url:'https://app.roku.com/watch/'+episode.id});get('provenance').textContent='Source: The Roku Channel · SheepBox bonus rotation';status('Authorizing Roku playback…');
    const offer=await k.resolve({signal:loading.signal,continuePlayback:knightStarted});if(!active())return;
    player=new WebPlayer(get('video'),{onStatus:text=>{if(active()){if(text==='Playing')knightStarted=true;status(text);}},onProgress:p=>{if(active()){k.queue.progress(p);k.save();}},onEnded:()=>{if(active()){k.queue.advance();k.save();tune(true);}}});
    await player.open(offer,{position:k.queue.position,title:episode.title});return;
   }
   if(chosen.kind==='pluto'){
    if(music(chosen)){
     musicInfo();status('Authorizing Roku’s live music stream…');
     const data=await request('/v1/music/playback',{signal:loading.signal,body:{referenceId:chosen.referenceId}});if(!active())return;
     const offer=rokuMusicOffer(data,chosen);player=new WebPlayer(get('video'),{onStatus:(text,type)=>{if(active())status(type==='error'?'Roku’s live stream could not start here. Retry or use Source & credits.':text);}});
     await player.open(offer,{title:chosen.name});if(!active())return;
     get('play').hidden=false;try{await player.video.play();get('play').hidden=true;}catch(error){status(error.name==='NotAllowedError'?'Ready — press Play to watch.':'Roku’s live stream could not start here. Retry or use Source & credits.');}return;
    }
    const nowProgram=chosen.programs.find(p=>p.start<=now&&p.end>now);get('title').textContent=nowProgram?.title??chosen.name;get('time').textContent=nowProgram?clock(nowProgram.start)+'–'+clock(nowProgram.end):'Live Pluto TV';get('description').textContent=nowProgram?.description??'The original Pluto channel with its normal advertising.';sources(chosen.source);status('Authorizing Pluto’s live stream…');
    const offer=await request('/v1/pluto/playback',{signal:loading.signal,body:{channelId:chosen.plutoId}});if(!active())return;
    player=new WebPlayer(get('video'),{onStatus:(text,type)=>{if(active())status(type==='error'?'Pluto could not play inside this browser. Use its source link or the Android app.':text);}});
    await player.open({...offer,nativeHlsPreferred:true},{title:chosen.name});if(!active())return;
    get('play').hidden=false;try{await player.video.play();get('play').hidden=true;}catch(error){status(error.name==='NotAllowedError'?'Ready — press Play to watch.':'Pluto could not start here. Use its source link or the Android app.');}return;
   }
   if(!slot)throw Error('This station has no current source program. Retry shortly.');
   get('title').textContent=slot.item.title;get('time').textContent=clock(slot.item.start)+'–'+clock(slot.item.end);get('description').textContent=slot.item.commercial?'The original recorded commercial break.':'Playing the same program and source file as the reference feed.';
   const fallback=slot.item.fallbackUrl&&slot.segment.url===slot.item.url,media=referenceMediaUrl(useFallback&&fallback?slot.item.fallbackUrl:slot.segment.url);sources(slot.segment.source,media);status('Tuning in…');
   player=new WebPlayer(get('video'),{onStatus:(text,type)=>{if(!active())return;if(type==='error'&&fallback&&!useFallback&&fallbackKey!==slot.item.id){fallbackKey=slot.item.id;tune(true,true);}else status(text);}});
   await player.open({kind:'video',url:media,offset:Math.max(0,(Date.now()-slot.start)/1000),live:true},{title:slot.item.title});if(!active())return;
   playback=retroPlayback(player.video,{slot,signal:loading.signal,isCurrent:active,onStatus:status,onBlocked:blocked=>{if(active())get('play').hidden=!blocked;}});playback.play();
  }catch(error){if(active()&&error.name!=='AbortError')status(error.message);}
 }
 function weather(own,trackTitle='Instrumental jazz'){
  const weatherSignal=loading.signal;weatherDisplay=mountWeatherDisplay(get('video'),player.video,{station:channel.name,track:trackTitle,signal:weatherSignal});get('weather-location').hidden=false;get('weather-source').hidden=false;
  async function update(){
   let report;try{report=await loadLocalWeather({signal:weatherSignal,area:weatherOverride});}catch{if(weatherSignal.aborted)return;report=unavailableWeather();}
   if(own!==generation||signal.aborted)return;weatherDisplay.show(report);get('title').textContent=report.location+' · Local weather';get('description').textContent=report.pages.map(p=>p.title+'\n'+p.text).join('\n\n');get('weather-source').href=report.sourceUrl??'https://www.weather.gov/';get('provenance').textContent='Weather: National Weather Service · Jazz: Kevin MacLeod (incompetech.com), CC BY 4.0. Full track credits: Source & credits.';
  }
  update();const timer=setInterval(update,600000);weatherSignal.addEventListener('abort',()=>clearInterval(timer),{once:true});
 }
 async function refresh(){
  if(refreshing||signal.aborted)return;refreshing=true;
  try{
   const fresh=referenceStationCatalog(await request('/v2/retro',{signal}));
   if(signal.aborted)return;
   const {id,kind}=channel,pluto=new Map(catalog.channels.filter(c=>c.kind==='pluto').map(c=>[c.id,c.programs]));
   for(const c of fresh.channels)if(c.kind==='pluto')c.programs=pluto.get(c.id)??[];
   catalog=fresh;channel=selectReferenceChannel(catalog,id);
   const choices=['',...new Set(catalog.channels.map(c=>c.category))],select=get('category');
   if(choices.join('\0')!==[...select.options].map(o=>o.value).join('\0')){
    select.replaceChildren(...choices.map(value=>new Option(value||'All channels',value)));
    category=choices.includes(category)?category:'';select.value=category;
   }
   guide();
   if(channel.id!==id||channel.kind!==kind||kind==='ia')tune(channel.id!==id||channel.kind!==kind);
   loadPlutoGuide();updateNewsGuide();
  }catch{if(!signal.aborted&&catalog.coverage)get('coverage').textContent='The latest guide update could not load. Showing the last received source schedule.';}finally{refreshing=false;}
 }
 function loadPlutoGuide(){
  if(!catalog.channels.some(c=>c.kind==='pluto'))return;
  request('/v1/pluto/guide',{signal}).then(d=>{if(signal.aborted)return;plutoGuideError=d.missing?.length?'Pluto’s guide is unavailable here. Select the channel for its source link.':'';for(const c of catalog.channels.filter(c=>c.kind==='pluto'&&!music(c)))c.programs=d.channels.find(p=>p.channelId===c.plutoId)?.programs??[];guide();}).catch(error=>{plutoGuideError=error.message;if(!signal.aborted)guide();});
  request('/v1/music/guide',{signal}).then(d=>{if(signal.aborted)return;musicGuideError=d.missing?.length||d.shortGuides?.length?'Some Roku listings are currently incomplete.':'';for(const c of catalog.channels.filter(music))c.programs=d.channels.find(p=>p.referenceId===c.referenceId)?.programs??[];guide();}).catch(error=>{musicGuideError=error.message;if(!signal.aborted)guide();});
 }loadPlutoGuide();updateNewsGuide();
 function change(delta){channel=catalog.channels[(catalog.channels.indexOf(channel)+delta+catalog.channels.length)%catalog.channels.length];fallbackKey='';tune(true);}
 container.addEventListener('click',event=>{const button=event.target.closest('[data-retro-channel]');if(button){channel=catalog.channels.find(c=>c.id===button.dataset.retroChannel);fallbackKey='';tune(true);return;}switch(event.target.closest('[data-retro]')?.dataset.retro){case 'request':showChannelRequest({signal});break;case 'previous':change(-1);break;case 'next':change(1);break;case 'live':case 'retry':fallbackKey='';tune(true);break;case 'play':if(playback)playback.play();else player?.video?.play().then(()=>{get('play').hidden=true;}).catch(()=>status('Press Play in the video controls.'));break;case 'full':player?.fullscreen()?.catch(()=>status('Full screen is unavailable.'));break;}},{signal});
 get('search').addEventListener('input',event=>{query=event.target.value.trim().toLowerCase();guide();},{signal});get('category').addEventListener('change',event=>{category=event.target.value;guide();},{signal});
 document.addEventListener('keydown',event=>{if(event.target.closest?.('dialog')||event.target.matches?.('input,select,textarea')||event.ctrlKey||event.altKey||event.metaKey)return;if(/^[0-9]$/.test(event.key)){digits+=event.key;clearTimeout(digitTimer);status('Channel '+digits);digitTimer=setTimeout(()=>{const found=catalog.channels.find(c=>c.number===Number(digits));digits='';if(found){channel=found;tune(true);}else status('That channel is not in the lineup.');},800);event.preventDefault();}if(get('video').contains(event.target)&&['ArrowUp','ChannelUp','ArrowDown','ChannelDown'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();change(['ArrowUp','ChannelUp'].includes(event.key)?1:-1);}},{signal,capture:true});
 const timer=setInterval(()=>{if(current&&Date.now()>=current.end)tune();if(current&&Date.now()<current.start)tune(true);},500),guideTimer=setInterval(guide,30000),refreshTimer=setInterval(refresh,600000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(Date.now()-catalog.fetchedAt>600000)refresh();else if(!['roku','pluto','news'].includes(channel.kind))tune(true);guide();}},{signal});
 signal.addEventListener('abort',()=>{stop();clearInterval(timer);clearInterval(guideTimer);clearInterval(refreshTimer);clearTimeout(digitTimer);},{once:true});
 const weatherButton=document.createElement('button');weatherButton.className='button secondary';weatherButton.id='retro-weather-location';weatherButton.textContent='Weather location';weatherButton.hidden=true;
 weatherButton.addEventListener('click',()=>showWeatherLocation({signal,area:weatherOverride,onChange:area=>{weatherOverride=area;clearWeatherCache();if(channel.kind==='weather')tune(true);}}),{signal});
 const weatherSource=document.createElement('a');weatherSource.className='button ghost';weatherSource.id='retro-weather-source';weatherSource.textContent='Weather source ↗';weatherSource.target='_blank';weatherSource.rel='noopener noreferrer';weatherSource.hidden=true;
 container.querySelector('.retro-info .button-row').append(weatherButton,weatherSource);
 guide();tune(true);if(direct)refresh();
}
