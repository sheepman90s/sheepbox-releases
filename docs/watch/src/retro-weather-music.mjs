const ROOT='https://sheepbox-roku-guest-preview.aj-2e2.workers.dev/assets/weather-music/';
export const WEATHER_MUSIC_CREDITS=ROOT+'credits.html';
export const WEATHER_JAZZ=[['local-forecast','Local Forecast'],['local-forecast-slower','Local Forecast - Slower'],['local-forecast-elevator','Local Forecast - Elevator']].map(([id,title])=>({id,title,artist:'Kevin MacLeod',url:ROOT+id+'.mp3'}));
export function shuffledWeatherJazz(lastId='',random=Math.random){
 const tracks=WEATHER_JAZZ.slice();for(let i=tracks.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[tracks[i],tracks[j]]=[tracks[j],tracks[i]];}
 if(tracks[0].id===lastId)[tracks[0],tracks[1]]=[tracks[1],tracks[0]];return tracks;
}
