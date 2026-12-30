'use strict';
const $=id=>document.getElementById(id);
const view=$('view'),dialog=$('dialog'),body=$('dialog-content');
const model={me:null,items:[],screen:{type:'discover',q:''},list:'all',epoch:0,detail:0};
const el=(tag,cls,value)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(value!==undefined)node.textContent=value;return node;};
const put=(node,...children)=>{node.append(...children.flat());return node;};
const button=(label,fn,variant='')=>{
 const b=el('button','button '+variant,label);b.type='button';
 b.addEventListener('click',async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){flash(e.message,true);}finally{b.disabled=false;}});
 return b;
};
const link=(label,to,classes='button low')=>{
 const a=el('a',classes,label);a.href=to;return a;
};
let timer=0;
function flash(msg,inside=false){
 const n=$('flash');n.hidden=false;n.textContent=msg;$('live').textContent=msg;
 if(inside&&dialog.open){let e=$('dialog-error');if(!e){e=el('p','quiet');e.id='dialog-error';e.setAttribute('role','alert');body.prepend(e);}e.textContent=msg;}
 clearTimeout(timer);timer=setTimeout(()=>{n.hidden=true;},5000);
}
async function api(path,options={}){
 const method=options.method||'GET',init={method,credentials:'same-origin'};
 if(method!=='GET'){
  init.headers={'X-CSRF-Token':model.me?.csrf||''};
  if(options.data!==undefined){init.headers['Content-Type']='application/json';init.body=JSON.stringify(options.data);}
 }
 const response=await fetch(path,init);
 const data=await response.json();
 if(!response.ok)throw new Error(data.error||'Something went wrong.');
 return data;
}
const safeImage=/^https:\/\/image\.tmdb\.org\/t\/p\/w342\/[\w-]+\.(jpg|png|webp)$/i;
function art(item,shape='▱'){
 const themes=['orbit','forest','ice','ember','sand','storm'];
 const node=put(el('div','art '+(themes.includes(item.theme)?item.theme:'orbit')),el('span',null,shape));node.setAttribute('aria-hidden','true');
 if(safeImage.test(item.poster||'')){
  const img=document.createElement('img');img.alt='';img.loading='lazy';img.src=item.poster;
  img.onerror=()=>img.remove();node.append(img);
 }
 return node;
}
function tile(item){
 const saved=model.items.find(x=>x.key===item.key);
 const sub=[item.kind==='tv'?'TV series':'Film',item.year].filter(Boolean).join(' · ');
 const card=button(item.title,()=>openTitle(item.key),'project tile');
 card.replaceChildren(art(item,item.kind==='tv'?'▣':'▱'),put(el('span','card-info'),el('strong',null,item.title),el('span','tag',sub),
  ...(saved?[el('span','item-badge',saved.status==='watched'?(saved.rating?'Watched · '+saved.rating+'/10':'Watched'):'On your watchlist')]:[])));
 return card;
}
function guideTile(g){
 const card=button(g.title,()=>goto({type:'guide',id:g.id,mode:'release'}),'project');
 card.replaceChildren(art(g,'◎'),put(el('span','card-info'),el('strong',null,g.title),el('span','tag',g.tag||'WATCH ORDER')));
 return card;
}
function cluster(label,subtitle,nodes,cls){
 return put(el('section','cluster'),put(el('header','section-head'),el('h2',null,label),el('p',null,subtitle)),put(el('div',cls),nodes));
}
function setItems(items){model.items=items;$('count').textContent=items.length;}
function syncRegions(){
 for(const [id,name] of Object.entries(model.me.countries)){
  let o=$('region').querySelector('[value="'+id+'"]');
  if(!o){o=el('option',null,name);o.value=id;$('region').append(o);}
 }
 $('region').value=model.me.profile.region;
}
function goto(state,{scroll=true}={}){
 model.screen=state;void display();
 if(scroll)window.scrollTo(0,state.type==='discover'?0:view.offsetTop-24);
}
function pageHead(kicker,title,desc){
 return put(el('header','lineup-head'),el('div','eyebrow',kicker),el('h1',null,title),el('p','quiet',desc));
}
async function display(){
 const txn=++model.epoch,state=model.screen;
 $('hero').hidden=state.type!=='discover';
 $('discover').setAttribute('aria-current',state.type==='discover'?'page':'false');
 $('shelf').setAttribute('aria-current',state.type==='shelf'?'page':'false');
 try{
  if(state.type==='shelf'){drawShelf();return;}
  if(state.type==='guide'){
   const info=await api('/api/guide/'+encodeURIComponent(state.id)+'?mode='+state.mode);
   if(txn===model.epoch)drawGuide(info);
   return;
  }
  const data=await api('/api/search?q='+encodeURIComponent(state.q));
  if(txn!==model.epoch)return;
  const children=[];
  if(data.guides.length)children.push(cluster('Watch-order guides',state.q?'Collections related to your search':'Pick a collection and see what’s next.',data.guides.map(guideTile),'guides'));
  if(data.items.length)children.push(cluster(state.q?'Titles matching “'+state.q+'”':'Browse the starter catalog',
   data.limited?'Starter catalog. Live results aren’t available right now.':'Movies and TV, in one place.',data.items.map(tile),'tiles'));
  if(!children.length)children.push(el('p','quiet','No matches. Try a title, series, or a different spelling.'));
  view.replaceChildren(...children);
  $('live').textContent=data.items.length+' titles and '+data.guides.length+' collections.';
 }catch(e){if(txn===model.epoch)view.replaceChildren(el('p','quiet',e.message),button('Try again',display,'low'));}
}
function drawGuide(g){
 const wrap=put(el('section','page'),button('← Discover',()=>goto({type:'discover',q:''}),'low'),
  pageHead('WATCH ORDER',g.title,g.note));
 if(g.timeline){
  const toggles=el('div','filters');toggles.setAttribute('aria-label','Watch order');
  for(const [mode,name] of [['release','Release order'],['timeline','Story timeline']]){
   const b=button(name,()=>goto({type:'guide',id:g.id,mode},{scroll:false}),'low');
   b.setAttribute('aria-pressed',String(g.mode===mode));toggles.append(b);
  }
  wrap.append(toggles);
 }
 const next=g.items.find(x=>x.key===g.next);
 wrap.append(el('p','tagline',g.watched+' of '+g.items.length+' watched. '+(next?'Next: '+next.title+'.':'You’re caught up.')));
 const list=el('ol','list');
 for(const item of g.items){
  const entry=put(el('div','entry'),put(el('h2'),button(item.title,()=>openTitle(item.key),'low')),el('p',null,[item.year,item.watched?'Watched':item.key===g.next?'Up next':'Not yet watched'].filter(Boolean).join(' · ')));
  list.append(put(el('li',item.key===g.next?'next':''),el('span','index',String(item.step).padStart(2,'0')),entry,
   put(el('div','item-actions'),button(item.watched?'Edit':'Log watched',item.watched?()=>openTitle(item.key):()=>save(item.key,{status:'watched',rating:null,favorite:model.items.find(x=>x.key===item.key)?.favorite||false}),'low'))));
 }
 view.replaceChildren(put(wrap,list));
}
function drawShelf(){
 const section=put(el('section','page'),pageHead('YOUR COLLECTION','My shelf',model.items.length?'Rank favorites and pick what to watch next.':'Start by saving a title from Discover.'));
 const filters=el('div','filters');
 for(const [value,label] of [['all','All titles'],['watched','Watched'],['planned','Watchlist'],['favorites','Favorites']]){
  const b=button(label,()=>{model.list=value;drawShelf();},'low');b.setAttribute('aria-pressed',String(model.list===value));filters.append(b);
 }
 filters.append(button('Share watched titles',openShare,'primary'));
 const items=model.items.filter(x=>model.list==='all'||(model.list==='favorites'?x.favorite:x.status===model.list));
 const list=el('ol','list');
 items.forEach((v,i)=>list.append(put(el('li'),el('span','index',String(i+1).padStart(2,'0')),
  put(el('div','entry'),put(el('h2'),button(v.item.title,()=>openTitle(v.key),'low')),
    el('p',null,[v.status==='watched'?'Watched':'Watchlist',v.rating?v.rating+'/10':null,v.favorite?'★ Favorite':null].filter(Boolean).join(' · '))),
  put(el('div','item-actions'),button('Edit',()=>openTitle(v.key),'low')))));
 view.replaceChildren(put(section,filters,items.length?list:el('p','quiet','Nothing on this shelf view yet.')));
}
function modal(children){
 body.replaceChildren(...children);
 if(!dialog.open)dialog.showModal();
}
function sectionProviders(r){
 const box=put(el('section','providers'),el('h3',null,'Where to watch · '+(model.me.countries[r.region]||r.region)));
 const credits=put(el('small'),document.createTextNode('Availability by '),link('JustWatch','https://www.justwatch.com/',''),document.createTextNode(' via TMDB. Check the provider before renting or buying.'));
 if(r.state==='disabled')box.append(el('p','quiet','Live streaming listings aren’t enabled in this demo.'));
 else if(r.state==='unavailable')box.append(el('p','quiet','Couldn’t check availability right now.'));
 else if(r.state==='unlisted')box.append(el('p','quiet','No listing returned for this country. That doesn’t mean it’s unavailable.'),credits);
 else{
  for(const [key,label] of [['flatrate','Subscription'],['free','Free'],['ads','With ads'],['rent','Rent'],['buy','Buy']]){
   const names=r.items[key]||[];if(names.length)box.append(put(el('p'),el('strong',null,label+': '),document.createTextNode(names.join(', '))));
  }
  if(r.link&&/^https:\/\/www\.themoviedb\.org\//.test(r.link))box.append(link('Check listings ↗',r.link));
  box.append(credits);
 }
 return box;
}
async function save(key,data){
 const result=await api('/api/shelf/'+key,{method:'PUT',data});setItems(result.items);
 flash(data.status==='watched'?'Saved to watched.':'Saved to your watchlist.');void display();
}
async function openTitle(key){
 const op=++model.detail;
 const local=model.items.find(x=>x.key===key);
 modal([el('p','quiet','Opening title…')]);
 let item;
 try{item=await api('/api/title/'+key);}catch(e){if(!local){if(op===model.detail)body.replaceChildren(el('p','quiet',e.message));return;}item=local.item;}
 if(op!==model.detail||!dialog.open)return;
 const status=el('select');status.setAttribute('aria-label','Watch status');
 for(const [id,name] of [['planned','Want to watch'],['watched','Watched']]){const o=el('option',null,name);o.value=id;status.append(o);}
 status.value=local?.status||'planned';
 const rate=el('select');rate.setAttribute('aria-label','Rating');
 for(let i=0;i<=10;i++){const o=el('option',null,i?i+' / 10':'Unrated');o.value=String(i);rate.append(o);}
 rate.value=String(local?.rating||0);
 const favorite=el('input');favorite.type='checkbox';favorite.checked=local?.favorite||false;
 function toggle(){rate.disabled=status.value!=='watched';if(rate.disabled)rate.value='0';}
 status.addEventListener('change',toggle);toggle();
 const fields=put(el('fieldset'),put(el('label'),document.createTextNode('Watch status'),status),put(el('label'),document.createTextNode('Rating'),rate),put(el('label','checkbox'),favorite,document.createTextNode('Favorite')));
 const saves=put(el('div','item-actions'),button('Save to my shelf',async()=>{await save(key,{status:status.value,rating:Number(rate.value)||null,favorite:favorite.checked});dialog.close();},'primary'));
 if(local)saves.append(button('Remove from shelf',async()=>{const res=await api('/api/shelf/'+key,{method:'DELETE'});setItems(res.items);dialog.close();flash('Removed from your shelf.');void display();},'low'));
 const wait=el('div','providers','Checking your region…');
 const guides=item.guides||[];
 const guideButtons=put(el('div','filters'),guides.map(g=>button('Order · '+g.title,()=>{dialog.close();goto({type:'guide',id:g.id,mode:'release'});},'low')));
 const neighbors=el('div','filters');
 for(const g of guides){
  if(!g.order)continue;
  if(g.previous)neighbors.append(button(g.order+' · Before: '+g.previous.title,()=>openTitle(g.previous.key),'low'));
  if(g.next)neighbors.append(button(g.order+' · After: '+g.next.title,()=>openTitle(g.next.key),'low'));
 }
 const poster=item.poster?art(item):null;
 modal([el('p','eyebrow',(item.kind==='tv'?'TV SERIES':'MOVIE')+' / '+(item.year||'YEAR UNLISTED')),el('h2',null,item.title),
  ...(poster?[poster]:[]),el('p','quiet',item.overview||'No synopsis available.'),guideButtons,neighbors,fields,saves,wait]);
 try{const provider=await api('/api/providers/'+key+'?region='+model.me.profile.region);if(op===model.detail&&dialog.open)wait.replaceWith(sectionProviders(provider));}
 catch{if(op===model.detail&&dialog.open)wait.textContent='Could not check your region.';}
}
function openShare(){
 const watched=model.items.filter(x=>x.status==='watched');
 const selectors=el('div','select-list'),inputs=[];
 for(const row of watched){
  const c=el('input');c.type='checkbox';c.value=row.key;inputs.push(c);
  selectors.append(put(el('label','checkbox'),c,document.createTextNode(row.item.title)));
 }
 const status=el('div');
 const publish=button('Create share link',async()=>{
  const keys=inputs.filter(x=>x.checked).map(x=>x.value);
  if(!keys.length)throw new Error('Select at least one watched title.');
  const data=await api('/api/share',{method:'POST',data:{keys}});
  const address=location.origin+data.path, input=el('input','share-link');input.value=address;input.readOnly=true;input.setAttribute('aria-label','Share link');
  status.replaceChildren(el('p','tagline','Anyone with this link can see this snapshot.'),input,button('Copy link',async()=>{try{await navigator.clipboard.writeText(address);flash('Link copied.');}catch{input.select();flash('Select and copy the link.');}},'low'),link('Open shared shelf',data.path));
 },'primary');
 if(!watched.length)publish.disabled=true;
 modal([el('p','eyebrow','PRIVATE BY DEFAULT'),el('h2',null,'Share a snapshot'),el('p','quiet','Pick the watched titles you want others to see. Only those titles, your display name and ratings are shared. The link expires in 30 days. Creating another replaces it.'),
  watched.length?selectors:el('p','quiet','Log a watched title first.'),put(el('div','item-actions'),publish,button('Revoke any existing link',async()=>{await api('/api/share',{method:'DELETE'});status.replaceChildren(el('p','quiet','Share link revoked.'));},'low')),status]);
}
function openProfile(){
 if(!model.me)return;
 const name=el('input');name.value=model.me.profile.name;name.maxLength=64;
 const region=el('select');for(const [id,label] of Object.entries(model.me.countries)){const o=el('option',null,label);o.value=id;region.append(o);}region.value=model.me.profile.region;
 const controls=put(el('div','profile-actions'),button('Save profile',async()=>{const result=await api('/api/profile',{method:'POST',data:{name:name.value,region:region.value}});model.me.profile=result.profile;syncRegions();dialog.close();flash('Profile saved.');},'primary'));
 if(model.me.features.google&&!model.me.profile.signed)controls.append(button('Continue with Google',async()=>{
  const result=await api('/api/auth/google',{method:'POST'});const to=new URL(result.url);if(to.origin==='https://accounts.google.com')location.assign(to);
 },'low'));
 if(model.me.profile.signed)controls.append(button('Sign out',async()=>{await api('/api/logout',{method:'POST'});location.assign('/');},'low'));
 const danger=button('Delete profile and shelf',()=>modal([el('h2',null,'Delete this profile?'),el('p','quiet','This removes the saved titles, ratings and share link. It can’t be undone.'),
  put(el('div','row'),button('Cancel',openProfile,'low'),button('Delete my data',async()=>{await api('/api/profile',{method:'DELETE'});location.assign('/');},'danger'))]),'danger');
 modal([el('p','eyebrow',model.me.profile.signed?'GOOGLE CONNECTED':'THIS BROWSER'),el('h2',null,'Your profile'),
  el('p','quiet',model.me.profile.signed?'Your shelf follows this Google account.':'This shelf is saved on the server but tied to this browser. Clearing its cookies loses access to a guest shelf.'),
  put(el('div','prefs'),put(el('label',null,'Display name'),name),put(el('label',null,'Streaming country'),region)),
  controls,el('hr'),danger]);
}
async function shareView(slug){
 $('hero').hidden=true;$('profile').hidden=true;$('region').hidden=true;$('shelf').hidden=true;$('discover').hidden=true;
 try{
  const v=await api('/api/public/'+slug);
  view.replaceChildren(put(el('section','page'),pageHead('SHARED SNAPSHOT',v.name+'’s shelf','A read-only selection of watched titles and ratings.'),put(el('ol','list'),v.items.map((r,i)=>put(el('li'),el('span','index',String(i+1).padStart(2,'0')),
   put(el('div','entry'),el('h2',null,r.item.title),el('p',null,[r.item.year,r.rating?r.rating+'/10':'Unrated',r.favorite?'★ Favorite':''].filter(Boolean).join(' · '))))))));
 }catch(e){view.replaceChildren(put(el('section','page'),el('h1',null,'Shelf unavailable'),el('p','quiet',e.message),link('Explore Continuity','/')));}
}
$('dismiss').addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{model.detail++;});
$('search').addEventListener('submit',e=>{e.preventDefault();goto({type:'discover',q:$('query').value.trim()},{scroll:false});});
$('discover').addEventListener('click',()=>{$('query').value='';goto({type:'discover',q:''});});
$('shelf').addEventListener('click',()=>goto({type:'shelf'}));
$('profile').addEventListener('click',openProfile);
$('region').addEventListener('change',async()=>{
 if(!model.me)return;
 try{const result=await api('/api/profile',{method:'POST',data:{name:model.me.profile.name,region:$('region').value}});model.me.profile=result.profile;flash('Streaming country updated.');}
 catch(e){syncRegions();flash(e.message);}
});
(async()=>{
 if(location.pathname.startsWith('/share/')){await shareView(location.pathname.slice(7));return;}
 try{model.me=await api('/api/me');setItems(model.me.items);syncRegions();
  const auth=new URLSearchParams(location.search).get('auth');
  if(auth){flash(auth==='ok'?'Google account connected.':'Could not complete Google sign-in. Your shelf is still here.');history.replaceState(null,'','/');}
  await display();
 }catch(e){view.replaceChildren(el('p','quiet',e.message));}
})();
