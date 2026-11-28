/** IMA's documented unmuted capability check: play, immediately pause, restore position. */
export async function checkUnmutedAutoplay(video,{signal,isCurrent=()=>true,timeoutMs=8000}={}){
 signal?.throwIfAborted();if(!isCurrent())return false;
 const position=video.currentTime;let timer,abort,expired=false;
 const playing=(async()=>video.play())();
 // A late resolution after cancellation must never restart a retired video.
 playing.then(()=>{if(expired||signal?.aborted||!isCurrent())video.pause();},()=>{});
 try{
  await Promise.race([playing,new Promise((_,reject)=>{timer=setTimeout(()=>{expired=true;reject(Error('Autoplay check timed out.'));},timeoutMs);}),new Promise((_,reject)=>{abort=()=>reject(signal.reason);signal?.addEventListener('abort',abort,{once:true});})]);
  signal?.throwIfAborted();return isCurrent();
 }catch(error){signal?.throwIfAborted();if(!isCurrent())return false;if(error?.name==='NotAllowedError'||expired)return false;throw error;}
 finally{clearTimeout(timer);if(abort)signal?.removeEventListener('abort',abort);video.pause();if(isCurrent()&&!signal?.aborted&&Number.isFinite(position))video.currentTime=position;}
}
