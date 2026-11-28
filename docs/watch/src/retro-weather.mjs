const API='https://sheepbox-roku-guest-preview.aj-2e2.workers.dev',KEY='sheepbox-weather-area-v1';
const text=v=>typeof v==='string'?v.trim():'',number=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const stamp=v=>Number.isFinite(Date.parse(v))?Date.parse(v):null;
const degrees=q=>number(q?.value)===null?null:q.unitCode==='wmoUnit:degC'?q.value*9/5+32:q.unitCode==='wmoUnit:degF'?q.value:null;
export const freshObservation=(d,now=Date.now())=>{const p=d?.properties,t=stamp(p?.timestamp);return t!==null&&now-t>=-300000&&now-t<=7200000&&(degrees(p.temperature)!==null||text(p.textDescription)!=='');};
export function nwsEndpoint(raw){const u=new URL(raw);if(u.protocol!=='https:'||u.hostname!=='api.weather.gov'||u.port||u.username||u.password||u.hash)throw Error('Unexpected weather endpoint');return u.href;}
export function weatherReport(area,point,forecast,observation,alerts,now=Date.now()){
 const pages=[],ticker=[],conditionsAvailable=freshObservation(observation,now),location=[area.city,area.state].filter(Boolean).join(', ')+(area.zip?' '+area.zip:'');
 if(conditionsAvailable){
  const p=observation.properties,temp=degrees(p.temperature),humidity=number(p.relativeHumidity?.value),wind=p.windSpeed,rawWind=number(wind?.value);
  const mph=rawWind===null||rawWind<0?null:wind.unitCode==='wmoUnit:km_h-1'?rawWind/1.609344:wind.unitCode==='wmoUnit:m_s-1'?rawWind*2.236936:wind.unitCode==='wmoUnit:mi_h-1'?rawWind:null;
  const angle=number(p.windDirection?.value),direction=angle!==null&&angle>=0&&angle<=360?['N','NE','E','SE','S','SW','W','NW'][Math.round(angle/45)%8]:'';
  if(temp!==null)ticker.push(`TEMP ${Math.round(temp)}°F`);if(humidity!==null&&humidity>=0&&humidity<=100)ticker.push(`HUMIDITY ${Math.round(humidity)}%`);if(mph!==null)ticker.push(`WIND ${direction?direction+' ':''}${Math.round(mph)} MPH`);
  let observed;try{observed=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZoneName:'short',timeZone:point?.properties?.timeZone||'UTC'}).format(new Date(p.timestamp));}catch{observed=new Date(p.timestamp).toLocaleTimeString();}
  pages.push({title:'Local conditions',text:[text(p.textDescription),ticker.join('   '),'Observed '+observed].filter(Boolean).join('\n'),section:'National Weather Service observations'});
 }
 const periods=(Array.isArray(forecast?.properties?.periods)?forecast.properties.periods:[]).filter(p=>stamp(p.endTime)>now&&(text(p.detailedForecast)||text(p.shortForecast)));
 for(const p of periods.slice(0,4))pages.push({title:text(p.name)||'Local forecast',text:text(p.detailedForecast)||text(p.shortForecast),section:'National Weather Service forecast'});
 const temp=p=>number(p.temperature)===null?'':p.temperatureUnit==='F'?Math.round(p.temperature)+'°F':p.temperatureUnit==='C'?Math.round(p.temperature*9/5+32)+'°F':'';
 for(let i=0;i<Math.min(14,periods.length);i+=5)pages.push({title:'Extended outlook',text:periods.slice(i,Math.min(i+5,14)).map(p=>[text(p.name),temp(p),text(p.shortForecast)].filter(Boolean).join(' · ')).join('\n'),section:'National Weather Service forecast'});
 if(!periods.length)pages.push({title:'Local forecast',text:'The forecast could not update. Please retry shortly.',section:'National Weather Service forecast'});
 const features=Array.isArray(alerts?.features)?alerts.features:null,active=(features??[]).map(f=>f.properties).filter(p=>p&&(!p.status||p.status==='Actual')&&(stamp(p.expires)??Infinity)>now);
 pages.unshift(...active.slice(0,4).map(p=>({title:text(p.event)||'Weather alert',text:[text(p.headline),text(p.description)].filter(Boolean).join('\n\n'),section:'National Weather Service alerts'})));
 if(features&&!active.length)pages.push({title:'Weather alerts',text:'No active National Weather Service alerts for this location.',section:'National Weather Service alerts'});
 return {pages,available:conditionsAvailable||periods.length>0||active.length>0,conditionsAvailable,location,timeZone:text(point?.properties?.timeZone),fetchedAt:now,ticker:ticker.join('   ')||'Forecast data: National Weather Service',sourceUrl:`https://forecast.weather.gov/MapClick.php?lat=${area.latitude}&lon=${area.longitude}`};
}
export function unavailableWeather(){return {pages:[{title:'Local forecast',text:'The local forecast could not load. Use Weather location to detect again or enter a US ZIP code. The music continues.',section:'SheepBox local weather'}],location:'Local weather',available:false,ticker:'Weather data: National Weather Service',timeZone:''};}
function validArea(a){return a&&a.country==='US'&&text(a.city)&&number(a.latitude)!==null&&number(a.longitude)!==null&&Math.abs(a.latitude)<=90&&Math.abs(a.longitude)<=180;}
export function savedWeatherArea(){try{const a=JSON.parse(localStorage.getItem(KEY));return validArea(a)?a:null;}catch{return null;}}
export function saveWeatherArea(area){if(area!==null&&!validArea(area))throw Error('Invalid local area');try{if(area)localStorage.setItem(KEY,JSON.stringify(area));else localStorage.removeItem(KEY);}catch{/* The caller also retains the selection for this session. */}clearWeatherCache();}
let cached;
export function clearWeatherCache(){cached=null;}
async function json(url,{signal,fetcher=fetch,nws=false}={}){
 if(nws)url=nwsEndpoint(url);
 const r=await fetcher(url,{credentials:'omit',cache:'no-store',headers:nws?{Accept:'application/geo+json'}:undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('Weather service returned HTTP '+r.status);if(nws&&r.url)nwsEndpoint(r.url);return r.json();
}
export async function weatherAreaFromZip(raw,{signal,fetcher=fetch}={}){
 const zip=String(raw).trim();if(!/^\d{5}$/.test(zip))throw Error('Enter a 5-digit US ZIP code.');
 const d=await json('https://api.zippopotam.us/us/'+zip,{signal,fetcher}),p=d.places?.[0];
 const a={country:'US',source:'zip',zip,city:p?.['place name'],state:p?.['state abbreviation'],latitude:Number(p?.latitude),longitude:Number(p?.longitude)};
 if(!validArea(a))throw Error('The ZIP lookup did not return a local area.');return a;
}
export async function loadLocalWeather({signal,area=savedWeatherArea(),fetcher=fetch,now=Date.now()}={}){
 signal?.throwIfAborted();
 const chosen=area??(cached&&now-cached.report.fetchedAt<600000?cached.area:await json(API+'/v1/weather/location',{signal,fetcher}));
 if(!validArea(chosen))throw Error('The local area could not be detected. Enter a US ZIP code.');
 const key=chosen.latitude.toFixed(4)+','+chosen.longitude.toFixed(4);
 if(cached?.key===key&&now-cached.report.fetchedAt<600000)return cached.report;
 try{
  const point=await json('https://api.weather.gov/points/'+key,{signal,fetcher,nws:true}),p=point.properties;
  const optional=url=>json(url,{signal,fetcher,nws:true}).catch(e=>{signal?.throwIfAborted();return null;});
  const [forecast,alerts,observation]=await Promise.all([optional(p.forecast),optional('https://api.weather.gov/alerts/active?point='+key),(async()=>{
   const stations=await optional(p.observationStations);
   for(const f of (stations?.features??[]).slice(0,3)){if(!f.id)continue;const o=await optional(f.id+'/observations/latest');if(freshObservation(o,now))return o;}return null;
  })()]);
  signal?.throwIfAborted();const report=weatherReport(chosen,point,forecast,observation,alerts,now);if(report.available)cached={key,area:chosen,report};return report;
 }catch(e){signal?.throwIfAborted();if(cached?.key===key&&now-cached.report.fetchedAt<3600000)return {...cached.report,delayed:true};throw e;}
}
export function weatherScreens(report,maxChars=300){
 return report.pages.flatMap(p=>{const chunks=[];let current='';for(const word of p.text.match(/\S+\s*/g)??[]){if(current&&current.length+word.length>maxChars){chunks.push(current.trim());current='';}current+=word;}if(current.trim())chunks.push(current.trim());return (chunks.length?chunks:['']).map(value=>({...p,text:value}));});
}
export function mountWeatherDisplay(surface,video,{station,track,signal}){
 const root=document.createElement('div');root.className='retro-weather-display';root.setAttribute('aria-label',station+' local weather');
 root.innerHTML='<div class="retro-weather-card"><header><span>SHEEPBOX WEATHER</span><span data-page></span></header><h3 data-section></h3><div class="retro-weather-copy"></div><footer><div><span data-date></span><time></time></div><p data-city>DETERMINING LOCAL AREA</p><p data-ticker></p></footer></div>';
 surface.classList.add('weather-active');surface.append(root);let report={...unavailableWeather(),pages:[{title:'Local forecast',text:'Determining your local forecast…',section:'SheepBox local weather'}]},screens=weatherScreens(report),started=Date.now();
 const get=s=>root.querySelector(s);
 function draw(){
  const index=Math.floor((Date.now()-started)/11000)%screens.length,p=screens[index];
  get('[data-page]').textContent=(index+1)+'/'+screens.length;get('[data-section]').textContent=p.section;get('.retro-weather-copy').textContent=p.title+'... '+p.text;
  const tz=report.timeZone?{timeZone:report.timeZone}:{};let date,clock;try{date=new Intl.DateTimeFormat('en-US',{weekday:'short',month:'short',day:'numeric',...tz}).format(new Date());clock=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',second:'2-digit',...tz}).format(new Date());}catch{date=new Date().toLocaleDateString();clock=new Date().toLocaleTimeString();}
  get('[data-date]').textContent=date;get('time').textContent=clock;get('[data-city]').textContent=report.location;
  get('[data-ticker]').textContent=report.delayed?'UPDATE DELAYED · LAST LOADED '+new Date(report.fetchedAt).toLocaleTimeString():report.available?report.ticker:'ORIGINAL MUSIC: '+track;
  root.hidden=video.videoWidth>0;
 }
 function destroy(){clearInterval(timer);root.remove();surface.classList.remove('weather-active');}
 const timer=setInterval(draw,1000);video.addEventListener('loadedmetadata',draw,{signal});video.addEventListener('resize',draw,{signal});signal.addEventListener('abort',destroy,{once:true});draw();
 return {show(value){report=value;screens=weatherScreens(report);started=Date.now();draw();},destroy};
}
export function showWeatherLocation({signal,area,onChange}){
 const dialog=document.createElement('dialog');dialog.className='channel-request-dialog';
 dialog.innerHTML='<form><h2>Local weather location</h2><p>The connection location is approximate. Enter a US ZIP code to override it.</p><label>US ZIP code<input name="zip" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" required></label><p role="status"></p><div class="channel-request-actions"><button class="button" type="submit">Save ZIP</button><button class="button secondary" type="button" data-detect>Detect automatically</button><button class="button ghost" type="button" data-cancel>Cancel</button></div></form>';
 const controller=new AbortController(),combined=AbortSignal.any([signal,controller.signal]);document.body.append(dialog);dialog.querySelector('input').value=area?.zip??'';
 dialog.addEventListener('close',()=>{controller.abort();dialog.remove();},{once:true});signal.addEventListener('abort',()=>dialog.close(),{once:true});
 dialog.querySelector('[data-cancel]').addEventListener('click',()=>dialog.close());
 dialog.querySelector('[data-detect]').addEventListener('click',()=>{saveWeatherArea(null);onChange(null);dialog.close();});
 dialog.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();const button=dialog.querySelector('[type=submit]'),status=dialog.querySelector('[role=status]');button.disabled=true;status.textContent='Looking up the ZIP code…';
  try{const next=await weatherAreaFromZip(dialog.querySelector('input').value,{signal:combined});if(combined.aborted)return;saveWeatherArea(next);onChange(next);dialog.close();}
  catch(error){if(!combined.aborted){status.textContent=error.message;button.disabled=false;}}
 });dialog.showModal();
}
