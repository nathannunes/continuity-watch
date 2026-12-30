const films = [
  [11,'Star Wars: A New Hope',1977,'A farm boy leaves home with two droids carrying plans that could change the war.','orbit'],
  [1891,'The Empire Strikes Back',1980,'The rebels scatter, and Luke searches for a teacher while the Empire closes in.','ice'],
  [1892,'Return of the Jedi',1983,'A rescue gives way to a final confrontation with the Empire.','forest'],
  [1893,'The Phantom Menace',1999,'Two Jedi escort a young queen through a growing political crisis.','sand'],
  [1894,'Attack of the Clones',2002,'An investigation reveals an army while a relationship complicates Anakin’s loyalties.','storm'],
  [1895,'Revenge of the Sith',2005,'With the war nearing its end, Anakin faces choices that will shape the Republic.','ember'],
  [140607,'The Force Awakens',2015,'A scavenger and a runaway soldier find a droid sought by both sides of a new conflict.','sand'],
  [181808,'The Last Jedi',2017,'Rey seeks answers from Luke while the Resistance tries to survive.','ice'],
  [181812,'The Rise of Skywalker',2019,'The Resistance follows an old threat to a final reckoning.','storm'],
  [120,'The Fellowship of the Ring',2001,'A hobbit inherits a ring and sets out with an unlikely company to keep it from its maker.','forest'],
  [121,'The Two Towers',2002,'The fractured fellowship fights on separate fronts as war spreads.','storm'],
  [122,'The Return of the King',2003,'The surviving company faces the last stages of the quest and the war.','ember'],
  [49051,'An Unexpected Journey',2012,'Bilbo joins a company of dwarves on a journey far from home.','forest'],
  [57158,'The Desolation of Smaug',2013,'The company pushes toward the Lonely Mountain and its guardian.','ember'],
  [122917,'The Battle of the Five Armies',2014,'Control of the mountain draws rival armies into conflict.','ice'],
  [603,'The Matrix',1999,'A programmer follows a trail of clues about the nature of his world.','forest'],
  [604,'The Matrix Reloaded',2003,'Neo and his allies race to protect the human city of Zion.','storm'],
  [605,'The Matrix Revolutions',2003,'The conflict between machines and humans reaches Zion.','ember'],
  [624860,'The Matrix Resurrections',2021,'A familiar programmer begins to question his life again.','ice']
];
const shows = [
  [62560,'Mr. Robot',2015,'A security engineer becomes entangled with a group intent on changing the world.','storm'],
  [94997,'House of the Dragon',2022,'A dispute over succession divides a dynasty.','ember'],
  [1399,'Game of Thrones',2011,'Rival houses struggle for an iron throne while an old threat rises in the north.','ice'],
  [100088,'The Last of Us',2023,'A reluctant escort crosses a fractured country with a teenage survivor.','forest'],
  [82856,'The Mandalorian',2019,'A bounty hunter takes a job that changes his route through the galaxy.','sand'],
  [80752,'See',2019,'A family must protect children whose abilities threaten an established order.','forest']
];
const seed = new Map([...films.map(x=>['movie',...x]),...shows.map(x=>['tv',...x])].map(([kind,id,title,year,overview,theme])=>{
 const key=kind+':'+id;
 return [key,{key,kind,id,title,year,overview,theme,poster:null}];
}));
export const guides = [
 {id:'skywalker',title:'Star Wars · Skywalker Saga',tag:'09 FILMS',theme:'orbit',
  note:'Scope: the nine main episodes. Release preserves the original reveals; timeline follows episode numbers.',
  release:[11,1891,1892,1893,1894,1895,140607,181808,181812].map(x=>'movie:'+x),
  timeline:[1893,1894,1895,11,1891,1892,140607,181808,181812].map(x=>'movie:'+x)},
 {id:'middle-earth',title:'Middle-earth',tag:'06 FILMS',theme:'forest',
  note:'Scope: Peter Jackson’s two theatrical trilogies. The Hobbit takes place first.',
  release:[120,121,122,49051,57158,122917].map(x=>'movie:'+x),
  timeline:[49051,57158,122917,120,121,122].map(x=>'movie:'+x)},
 {id:'matrix',title:'The Matrix',tag:'04 FILMS',theme:'storm',
  note:'Scope: the live-action films only. Animated shorts and games are not included.',
  release:[603,604,605,624860].map(x=>'movie:'+x),timeline:null},
 {id:'westeros',title:'Westeros',tag:'02 SERIES',theme:'ember',
  note:'Scope: two series, not an episode-level timeline. House of the Dragon is a prequel.',
  release:['tv:1399','tv:94997'],timeline:['tv:94997','tv:1399']}
];
export const countries = {US:'United States',CA:'Canada',FR:'France',GB:'United Kingdom',ES:'Spain',MX:'Mexico',IN:'India',AU:'Australia',DE:'Germany'};
export const itemKey = /^(movie|tv):[1-9][0-9]{0,9}$/;
export const guideKey = /^(?:[a-z-]{1,30}|tmdb-[1-9][0-9]{0,9})$/;
const imagePath = /^\/[A-Za-z0-9_-]{8,100}\.(?:jpg|png|webp)$/i;
const shorten = (s,max) => typeof s==='string' ? s.trim().slice(0,max) : '';
export const lookupSeed = key=>seed.get(key);
const image = name => typeof name==='string' && imagePath.test(name) ? 'https://image.tmdb.org/t/p/w342'+name : null;
export function normalize(obj,kind){
 if(!obj||!['movie','tv'].includes(kind)||!Number.isInteger(obj.id)||obj.id<=0||obj.id>9999999999||obj.adult)return null;
 const title=shorten(kind==='movie'?obj.title:obj.name,180);
 if(!title)return null;
 const key=kind+':'+obj.id;
 return {key,kind,id:obj.id,title,year:Number((obj.release_date||obj.first_air_date||'').slice(0,4))||null,
  overview:shorten(obj.overview,1200),poster:image(obj.poster_path),theme:seed.get(key)?.theme||'orbit'};
}
export function prioritize(items,watches,mode){
 if(!['release','timeline'].includes(mode))throw new TypeError('Invalid watch order');
 const seen=new Set(watches.filter(x=>x.status==='watched').map(x=>x.key));
 const marked=items.map((item,index)=>({...item,step:index+1,watched:seen.has(item.key)}));
 return {items:marked,next:marked.find(x=>!x.watched)?.key??null,watched:marked.filter(x=>x.watched).length};
}
export function sortRelease(people){
 // Preserve exact release date when known, put unknown dates last; ties use stable ID.
 const when=x=>/^\d{4}-\d{2}-\d{2}$/.test(x.release_date||'')?x.release_date:'9999-99-99';
 return [...people].sort((a,b)=>when(a).localeCompare(when(b))||a.id-b.id);
}
const allowedProviderLink = /^https:\/\/www\.themoviedb\.org\/(?:movie|tv)\/[0-9][A-Za-z0-9/-]*(?:\?[A-Za-z0-9=&_-]*)?$/;
export function regionProviders(obj,region){
 const r=obj?.results?.[region], items={};
 if(!r)return {state:'unlisted',items,link:null};
 for(const prop of ['flatrate','free','ads','rent','buy']){
  items[prop]=[...new Set((Array.isArray(r[prop])?r[prop]:[]).map(x=>shorten(x.provider_name,80)).filter(Boolean))].slice(0,24);
 }
 return {state:Object.values(items).some(x=>x.length)?'listed':'unlisted',items,link:allowedProviderLink.test(r.link||'')?r.link:null};
}
export function catalog({token='',request=fetch}={}){
 const cache=new Map();const inflight=new Map();
 async function remote(path,query={},ttl=180000){
  if(!token)throw new Error('Movie data is not configured');
  const url=new URL('https://api.themoviedb.org/3'+path);
  for(const [key,value] of Object.entries(query))url.searchParams.set(key,value);
  const key=url.toString(), old=cache.get(key);
  if(old&&old.until>Date.now())return old.value;
  if(inflight.has(key))return inflight.get(key);
  if(inflight.size>=20)throw new Error('Movie data busy');
  const task=(async()=>{
   const response=await request(url,{headers:{Accept:'application/json',Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(5000)});
   if(!response.ok)throw new Error('Movie data unavailable');
   const value=await response.json();if(cache.size>=250)cache.delete(cache.keys().next().value);
   cache.set(key,{until:Date.now()+ttl,value});return value;
  })();
  inflight.set(key,task);try{return await task;}finally{inflight.delete(key);}
 }
 async function search(q){
  const cleaned=q.trim().toLowerCase();
  const localGuides=guides.filter(g=>!cleaned||g.title.toLowerCase().includes(cleaned)||g.release.some(key=>seed.get(key).title.toLowerCase().includes(cleaned)));
  const localItems=[...seed.values()].filter(x=>!cleaned||x.title.toLowerCase().includes(cleaned));
  if(!token||cleaned.length<2)return {items:localItems.slice(0,24),guides:localGuides,limited:!token};
  const results=await Promise.allSettled([
   remote('/search/multi',{query:q,include_adult:'false'}),
   remote('/search/collection',{query:q,include_adult:'false'})
  ]);
  const merged=new Map();
  for(const raw of (results[0].value?.results||[])){
   const t=normalize(raw,raw.media_type);if(t)merged.set(t.key,t);
  }
  for(const t of localItems)if(!merged.has(t.key))merged.set(t.key,t);
  const outer=(results[1].value?.results||[]).filter(x=>Number.isInteger(x.id)&&x.id>0&&x.id<=9999999999&&!x.adult).slice(0,8).map(x=>({id:'tmdb-'+x.id,title:shorten(x.name,140),tag:'TMDB COLLECTION',theme:'ice'})).filter(x=>x.title);
  return {items:[...merged.values()].slice(0,24),guides:[...localGuides,...outer],limited:results.some(x=>x.status==='rejected')};
 }
 async function title(key){
  const [kind,id]=key.split(':');
  let row=seed.get(key);let collection=null;let unavailable=false;
  if(token){try{
   const raw=await remote('/'+kind+'/'+id);
   row=normalize(raw,kind)||null;
   const cc=raw.belongs_to_collection;
   if(cc&&Number.isInteger(cc.id)&&cc.id>0&&cc.id<=9999999999)collection={id:'tmdb-'+cc.id,title:shorten(cc.name,140)};
  }catch{unavailable=true;}}
  const local=guides.filter(g=>g.release.includes(key)).map(({id,title,timeline,release})=>{
   const order=timeline||release, index=order.indexOf(key);
   const neighbor=i=>{const row=seed.get(order[i]);return row?{key:row.key,title:row.title}:null;};
   return {id,title,order:timeline?'Story order':'Release order',previous:neighbor(index-1),next:neighbor(index+1)};
  });
  if(!row&&unavailable)throw new Error('Movie data unavailable');
  return row?{...row,guides:[...local,...(collection?[collection]:[])]}:null;
 }
 async function guide(id,mode,watches){
  const local=guides.find(g=>g.id===id);
  if(local){
   const sequence=mode==='timeline'&&local.timeline?local.timeline:local.release;
   return {...local,timeline:!!local.timeline,mode:mode==='timeline'&&local.timeline?'timeline':'release',...prioritize(sequence.map(key=>seed.get(key)),watches,mode)};
  }
  if(!token||!id.startsWith('tmdb-'))return null;
  const c=await remote('/collection/'+id.slice(5));
  const rows=sortRelease(c.parts||[]).map(x=>normalize(x,'movie')).filter(Boolean);
  return {id,title:shorten(c.name,140),note:'Release order from TMDB. No verified story timeline is available for this collection.',mode:'release',timeline:false,...prioritize(rows,watches,'release')};
 }
 async function providers(key,region){
  if(!token)return {state:'disabled',items:{},link:null,region};
  try{const [kind,id]=key.split(':');return {...regionProviders(await remote('/'+kind+'/'+id+'/watch/providers',{},900000),region),region};}
  catch{return {state:'unavailable',items:{},link:null,region};}
 }
 return {search,guide,title,providers,live:!!token};
}
