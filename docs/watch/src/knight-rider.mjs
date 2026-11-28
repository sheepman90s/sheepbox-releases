import {KnightRiderQueue} from './knight-rider-queue.mjs';
import {RokuPublisherAds} from './roku-ads.mjs';
import {safeUrl} from './core.mjs';
const BACKEND='https://sheepbox-roku-guest-preview.aj-2e2.workers.dev',KEY='sheepbox-knight-rider-queue-v1';
export const knightPreviewEnabled=()=>new URLSearchParams(globalThis.location?.search??'').get('knightPreview')==='1';
async function api(path,{signal,episodeId}={}){
 const response=await fetch(BACKEND+path,{method:episodeId?'POST':'GET',credentials:'omit',cache:'no-store',headers:episodeId?{'Content-Type':'application/json'}:undefined,body:episodeId?JSON.stringify({episodeId}):undefined,signal:signal?AbortSignal.any([signal,AbortSignal.timeout(40000)]):AbortSignal.timeout(40000)});
 if(!response.ok)throw Error(response.status===451?'This Roku preview is unavailable in your current region.':response.status===429?'Please wait a minute before retrying Knight Rider.':'Roku could not prepare this channel. Retry, or open Roku’s website.');
 return response.json();
}
export async function loadKnightRider({signal,storage=globalThis.localStorage}={}){
 const data=await api('/v1/episodes',{signal});if(data.schema!==1||data.complete!==true)throw Error('The complete free Knight Rider episode list could not load.');
 let saved;try{saved=JSON.parse(storage.getItem(KEY)??'{}');}catch{saved={};}
 const queue=new KnightRiderQueue(data.episodes,saved),save=()=>{try{storage.setItem(KEY,JSON.stringify(queue.snapshot()));}catch{/* The reserved order remains valid in memory when storage is unavailable. */}};
 queue.guide();save();
 return {queue,save,async resolve({signal,continuePlayback=false}={}){
  const episode=queue.current(),offer=await api('/v1/playback',{signal,episodeId:episode.id});
  if(offer.schema!==1||offer.sourceId!==episode.id||!safeUrl(offer.url,['vod-playlist.sr.roku.com'])||!safeUrl(offer.licenseUrl,['wv-license.sr.roku.com'])||!offer.adPolicy||!offer.targeting||!offer.content)throw Error('Roku did not provide a complete protected playback offer.');
  return {kind:'dash',url:offer.url,drm:{licenseUrl:offer.licenseUrl,refreshLicense:async({signal}={})=>{signal?.throwIfAborted();return offer.licenseUrl;}},autoplay:true,continuePlayback,
   createAds:(ima,options)=>new RokuPublisherAds(ima,{...options,offer,position:queue.position,storage})};
 }};
}
