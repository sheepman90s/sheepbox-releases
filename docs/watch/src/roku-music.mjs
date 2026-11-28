import {safeUrl} from './core.mjs';
// Same official channel brands; Roku's programme/ad clock can differ from Pluto.
export const ROKU_MUSIC_CHANNELS=Object.freeze([
 {referenceId:'pluto-mtv',sourceId:'7a406f20f6ad468f10f6b4752b30df56',title:'MTV Pluto TV'},
 {referenceId:'pluto-vevo-90s',sourceId:'4c0772ef75e1565183843b37e91591f8',title:"Vevo '90s"},
 {referenceId:'pluto-vevo-80s',sourceId:'fd8d765f98605129914b581147e7e8b2',title:"Vevo '80s"},
 {referenceId:'pluto-vevo-2000s',sourceId:'94759dbd58a65682bcc573932f725f46',title:'Vevo 2K'},
 {referenceId:'pluto-vevo-70s',sourceId:'e5dcad2b1c055d4d86a9f7bba9438da7',title:"Vevo '70s"},
 {referenceId:'pluto-vevo-pop',sourceId:'e50a8f06d3245c95a4e250dc5c33c2be',title:'Vevo Pop'},
 {referenceId:'pluto-vevo-r-b',sourceId:'6be3083b8ec2508495684e5087f8f86a',title:'Vevo R&B'},
 {referenceId:'pluto-vevo-country',sourceId:'1db9c603bb4e5d87b015f9963da1093e',title:'Vevo Country'}
]);
export const rokuMusicChannel=c=>c?.kind==='pluto'?ROKU_MUSIC_CHANNELS.find(m=>m.referenceId===c.referenceId):undefined;
export function rokuMusicOffer(data,channel){
 const expected=rokuMusicChannel(channel);
 if(!expected||data?.schema!==1||data.referenceId!==expected.referenceId||data.sourceId!==expected.sourceId||data.kind!=='dash'||data.live!==true||data.adPolicy?.noAds!==true||!Array.isArray(data.adBreaks)||data.adBreaks.length||data.adPolicy.adBreaks?.length)throw Error('Roku did not authorize this live channel with a supported advertising policy.');
 if(!safeUrl(data.url,['osm.sr.roku.com'])||!safeUrl(data.licenseUrl,['wv-license.sr.roku.com']))throw Error('Roku did not provide the expected protected stream.');
 return {...data,drm:{licenseUrl:data.licenseUrl,refreshLicense:async({signal}={})=>{signal?.throwIfAborted();return data.licenseUrl;}}};
}
