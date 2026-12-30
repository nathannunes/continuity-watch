import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeApp} from '../server.mjs';
import {catalog,normalize,regionProviders,sortRelease} from '../catalog.mjs';

const origin='http://localhost:8080';
async function harness(t,opts){
 const server=makeApp({origin,...opts});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 function browser(){
  let cookie='',csrf='';
  return async(path,method='GET',data,override={})=>{
   const headers={...(cookie?{Cookie:cookie}:{}),Origin:origin,'X-CSRF-Token':csrf,...override};
   if(data!==undefined)headers['Content-Type']='application/json';
   const r=await fetch(base+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data),redirect:'manual'});
   const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];
   const body=r.headers.get('content-type')?.includes('json')?await r.json():await r.text();
   if(body.csrf)csrf=body.csrf;
   return {status:r.status,body,headers:r.headers};
  };
 }
 return {browser,server};
}
test('offline search supports movies, series, and discoverable collections',async t=>{
 const h=await harness(t), a=h.browser();
 const result=(await a('/api/search?q=matrix')).body;
 assert.equal(result.guides[0].id,'matrix');assert.equal(result.items.length,4);
 const tv=(await a('/api/search?q=robot')).body;
 assert.equal(tv.items[0].kind,'tv');
 assert.equal((await a('/api/providers/movie:11')).body.state,'disabled');
 assert.equal((await a('/api/providers/movie:11?region=ZZ')).status,400);
});
test('release and timeline differ; logging skipped titles finds the first unwatched',async t=>{
 const {browser}=await harness(t),a=browser();await a('/api/me');
 assert.equal((await a('/api/guide/skywalker?mode=release')).body.next,'movie:11');
 assert.equal((await a('/api/guide/skywalker?mode=timeline')).body.next,'movie:1893');
 assert.equal((await a('/api/shelf/movie:1891','PUT',{status:'watched',rating:9,favorite:true})).status,200);
 assert.equal((await a('/api/guide/skywalker')).body.next,'movie:11');
 await a('/api/shelf/movie:11','PUT',{status:'watched',rating:10,favorite:false});
 assert.equal((await a('/api/guide/skywalker')).body.next,'movie:1892');
});
test('separate browser shelves, verified write origins, and rating validation',async t=>{
 const {browser}=await harness(t),a=browser(),b=browser();await a('/api/me');await b('/api/me');
 const row={status:'watched',rating:9,favorite:true};
 assert.equal((await a('/api/shelf/movie:11','PUT',row,{Origin:'https://not-continuity.test'})).status,403);
 assert.equal((await a('/api/shelf/movie:11','PUT',row,{'X-CSRF-Token':''})).status,403);
 assert.equal((await a('/api/shelf/movie:11','PUT',{...row,rating:11})).status,400);
 assert.equal((await a('/api/shelf/movie:11','PUT',{...row,status:'planned'})).status,400);
 await a('/api/shelf/movie:11','PUT',row);
 await a('/api/shelf/movie:120','PUT',{status:'watched',rating:10,favorite:false});
 assert.equal((await a('/api/me')).body.items[0].key,'movie:11');
 assert.equal((await b('/api/me')).body.items.length,0);
 assert.equal((await b('/api/shelf/movie:11','DELETE')).status,200);
 assert.equal((await a('/api/me')).body.items.length,2);
});
test('sharing is an explicit, read-only, expiring snapshot and can be revoked',async t=>{
 const {browser}=await harness(t), a=browser(), b=browser();
 await a('/api/me');
 await a('/api/profile','POST',{name:'Weekend projector',region:'FR'});
 await a('/api/shelf/movie:11','PUT',{status:'watched',rating:9,favorite:true});
 await a('/api/shelf/movie:120','PUT',{status:'planned',rating:null,favorite:false});
 assert.equal((await a('/api/share','POST',{keys:['movie:120']})).status,400);
 const one=await a('/api/share','POST',{keys:['movie:11']});
 assert.equal(one.status,201);
 const url=one.body.path.replace('/share/','/api/public/');
 const publicShelf=await b(url);
 assert.equal(publicShelf.body.items.length,1);
 assert.equal(publicShelf.body.name,'Weekend projector');
 assert.ok(publicShelf.body.expires>Date.now());
 assert.equal(publicShelf.headers.get('set-cookie'),null);
 assert.equal(publicShelf.body.csrf,undefined);
 await a('/api/shelf/movie:11','PUT',{status:'watched',rating:4,favorite:false});
 assert.equal((await b(url)).body.items[0].rating,9);
 await a('/api/share','POST',{keys:['movie:11']});
 assert.equal((await b(url)).status,404);
 const two=await a('/api/share','POST',{keys:['movie:11']});
 const newUrl=two.body.path.replace('/share/','/api/public/');
 await a('/api/share','DELETE');
 assert.equal((await b(newUrl)).status,404);
});
test('delete profile removes its session, shelf, and snapshot',async t=>{
 const {browser}=await harness(t),a=browser(),b=browser();await a('/api/me');
 await a('/api/shelf/movie:11','PUT',{status:'watched',rating:null,favorite:false});
 const one=await a('/api/share','POST',{keys:['movie:11']});
 await a('/api/profile','DELETE');
 assert.equal((await b(one.body.path.replace('/share/','/api/public/'))).status,404);
 assert.equal((await a('/api/me')).body.items.length,0);
});
test('account upgrade is opt-in and rejects invalid or replayed Google state',async t=>{
 const {browser}=await harness(t,{googleId:'demo-id',googleSecret:'demo-secret',verifyGoogle:async(code,auth)=>{
  assert.equal(code,'sample');assert.ok(auth.nonce);assert.ok(auth.verifier);
  return {sub:'mock-google-sub',name:'Movie person'};
 }});
 const a=browser(),other=browser();await a('/api/me');await other('/api/me');
 await a('/api/shelf/movie:11','PUT',{status:'watched',rating:8,favorite:false});
 const start=await a('/api/auth/google','POST');
 const params=new URL(start.body.url).searchParams;
 assert.equal(params.get('code_challenge_method'),'S256');
 assert.equal(params.get('redirect_uri'),origin+'/auth/google/callback');
 const callback='/auth/google/callback?state='+params.get('state')+'&code=sample';
 assert.equal((await other(callback)).headers.get('location'),'/?auth=failed');
 assert.equal((await a(callback)).headers.get('location'),'/?auth=ok');
 assert.equal((await a(callback)).headers.get('location'),'/?auth=failed');
 const after=(await a('/api/me')).body;
 assert.equal(after.profile.signed,1);assert.equal(after.items[0].rating,8);
 assert.equal(after.profile.name,'Movie person');assert.equal(after.profile.google_sub,undefined);
});
test('TMDB fixtures: stable cache, normalization and truthful country-specific provider states',async()=>{
 let calls=0;
 const now=new Date().getUTCFullYear();
 const t=catalog({token:'fake-for-unit-test',request:async(url,request)=>{
  calls++; assert.equal(url.origin,'https://api.themoviedb.org');
  assert.equal(request.headers.Authorization,'Bearer fake-for-unit-test');
  if(url.pathname.includes('providers'))return Response.json({results:{FR:{flatrate:[{provider_name:'Example partner'},{provider_name:'Example partner'}],link:'https://www.themoviedb.org/movie/11/watch?locale=FR'}}});
  if(url.pathname.includes('collection'))return Response.json({results:[]});
  return Response.json({results:[{id:11,title:'Star Wars',media_type:'movie',release_date:'1977-05-25'}]});
 }});
 const [a,b]=await Promise.all([t.search('Star Wars'),t.search('Star Wars')]);
 assert.equal(a.items[0].key,'movie:11');assert.deepEqual(a,b);assert.equal(calls,2);
 const fr=await t.providers('movie:11','FR');assert.deepEqual(fr.items.flatrate,['Example partner']);assert.equal(fr.state,'listed');
 assert.equal((await t.providers('movie:11','US')).state,'unlisted');assert.equal(calls,3);
 assert.equal(normalize({id:10,name:'Unsafe',poster_path:'http://example.test/a.jpg'},'tv').poster,null);
 assert.equal(normalize({id:10,title:'Hidden',adult:true},'movie'),null);
 assert.equal(regionProviders({results:{US:{link:'https://malicious.example/'}}},'US').link,null);
 assert.equal(sortRelease([{id:3},{id:2,release_date:now+'-06-02'},{id:1,release_date:now+'-06-01'}]).map(x=>x.id).join(','),'1,2,3');
});
test('SQLite persists shelves and sessions across restarts',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'continuity-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const path=join(dir,'test.sqlite');
 const a=makeApp({origin,db:path});await new Promise(r=>a.listen(0,'127.0.0.1',r));
 const root=s=>'http://127.0.0.1:'+s.address().port;
 let b;
 try{
  const me=await fetch(root(a)+'/api/me'),j=await me.json(),Cookie=me.headers.get('set-cookie').split(';')[0];
  await fetch(root(a)+'/api/shelf/movie:11',{method:'PUT',headers:{Cookie,Origin:origin,'Content-Type':'application/json','X-CSRF-Token':j.csrf},body:JSON.stringify({status:'watched',rating:8,favorite:false})});
  await new Promise(resolve=>a.close(resolve));
  b=makeApp({origin,db:path});await new Promise(r=>b.listen(0,'127.0.0.1',r));
  const after=await fetch(root(b)+'/api/me',{headers:{Cookie}}).then(r=>r.json());
  assert.equal(after.items[0].rating,8);
 }finally{if(a.listening)await new Promise(r=>a.close(r));if(b?.listening)await new Promise(r=>b.close(r));}
});

test('behind HTTPS proxy, secure cookie and exact public origin are enforced',async t=>{
 const publicOrigin='https://media.example.ts.net:8443';
 const {browser}=await harness(t,{origin:publicOrigin}), a=browser();
 const me=await a('/api/me');
 assert.match(me.headers.get('set-cookie'),/^__Host-continuity=.*HttpOnly; SameSite=Lax; Max-Age=7776000; Secure$/);
 assert.match(me.headers.get('strict-transport-security'),/max-age=31536000/);
 const entry={status:'watched',rating:8,favorite:false};
 assert.equal((await a('/api/shelf/movie:11','PUT',entry,{Origin:'https://media.example.ts.net'})).status,403);
 assert.equal((await a('/api/shelf/movie:11','PUT',entry,{Origin:publicOrigin})).status,200);
});
