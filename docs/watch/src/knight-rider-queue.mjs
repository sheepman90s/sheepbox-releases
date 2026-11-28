const ID=/^[a-f0-9]{32}$/;
export const KNIGHT_GUIDE_SECONDS=12*60*60;
/** Per-viewer shuffle reserved before playback; only metadata/IDs may be saved. */
export class KnightRiderQueue {
 constructor(episodes,saved={},random=Math.random){
  saved=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};
  this.random=random;this.pool=new Map();
  for(const e of episodes??[]){if(!ID.test(e?.id??'')||!e.title||!Number.isInteger(e.duration)||e.duration<1||e.duration>14400)throw Error('Knight Rider episode titles and runtimes could not be verified.');this.pool.set(e.id,e);}
  if(!this.pool.size)throw Error('No free Knight Rider episodes are available.');
  this.pending=(Array.isArray(saved.pending)?saved.pending:[]).slice(0,1000).filter(id=>this.pool.has(id));
  this.last=ID.test(saved.last??'')?saved.last:null;
  this.position=this.pending[0]===saved.currentId&&Number.isFinite(saved.position)?Math.max(0,saved.position):0;
 }
 fill(count){
  while(this.pending.length<count){
   const cycle=[...this.pool.keys()];for(let i=cycle.length-1;i>0;i--){const j=Math.floor(this.random()*(i+1));[cycle[i],cycle[j]]=[cycle[j],cycle[i]];}
   const previous=this.pending.at(-1)??this.last;
   if(cycle.length>1&&cycle[0]===previous)[cycle[0],cycle[1]]=[cycle[1],cycle[0]];
   this.pending.push(...cycle);
  }
 }
 guide(horizon=KNIGHT_GUIDE_SECONDS){
  if(!Number.isFinite(horizon)||horizon<=0||horizon>86400)throw Error('Invalid guide window.');
  const slots=[];let end=0;
  while(end<horizon){
   if(slots.length>=1000)throw Error('The complete guide window could not be prepared.');
   this.fill(slots.length+1);const episode=this.pool.get(this.pending[slots.length]);
   const duration=episode.duration-(slots.length===0?Math.min(this.position,episode.duration-1):0);
   slots.push({episode,start:end,end:end+duration});end+=duration;
  }
  return slots;
 }
 current(){this.fill(1);return this.pool.get(this.pending[0]);}
 progress(seconds){if(Number.isFinite(seconds))this.position=Math.max(0,Math.min(seconds,this.current().duration));}
 advance(){this.fill(1);this.last=this.pending.shift();this.position=0;this.guide();return this.current();}
 snapshot(){return {schema:1,pending:[...this.pending],last:this.last,currentId:this.current().id,position:this.position};}
}
