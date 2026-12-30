import {createServer} from 'node:http';
import {randomBytes,createHash,timingSafeEqual} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,resolve} from 'node:path';
import {readFileSync,mkdirSync} from 'node:fs';
import {catalog,countries,guideKey,itemKey} from './catalog.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const content=Object.fromEntries([
 ['/','index.html','text/html; charset=utf-8'],
 ['/app.js','app.js','text/javascript; charset=utf-8'],
 ['/style.css','style.css','text/css; charset=utf-8'],
 ['/favicon.svg','favicon.svg','image/svg+xml']
].map(([url,file,type])=>[url,[readFileSync(resolve(here,'public',file)),type]]));
const token=(len=32)=>randomBytes(len).toString('base64url');
const digest=x=>createHash('sha256').update(x).digest('hex');
const text=(x,n)=>typeof x==='string'?x.trim().slice(0,n):'';
const validToken=/^[A-Za-z0-9_-]{43}$/;
const validShare=/^[A-Za-z0-9_-]{24}$/;
const MAX=3000;
const now=()=>Date.now();
const DAY=86400000;
function same(a,b){return typeof a==='string' && typeof b==='string' && Buffer.byteLength(a)===Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a),Buffer.from(b));}
class Problem extends Error{constructor(status,message){super(message);this.status=status;}}
async function jsonBody(req,limit=16384){
 if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw new Problem(415,'Use JSON');
 const chunks=[];let size=0;
 for await(const chunk of req){
  size+=chunk.length;if(size>limit){req.resume();throw new Problem(413,'Request is too large');}
  chunks.push(chunk);
 }
 try{
  const value=JSON.parse(Buffer.concat(chunks).toString());
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error();
  return value;
 }catch{throw new Problem(400,'Invalid request');}
}
export function makeApp(opts={}){
 const origin=new URL(opts.origin||'http://localhost:8080').origin;
 const secure=origin.startsWith('https:');
 if(!secure && !['localhost','127.0.0.1','[::1]'].includes(new URL(origin).hostname))throw new Error('APP_ORIGIN must use HTTPS outside loopback');
 const path=opts.db||':memory:';
 if(path!==':memory:')mkdirSync(dirname(resolve(path)),{recursive:true,mode:0o700});
 const db=new DatabaseSync(path);
 db.exec(`
 PRAGMA foreign_keys=ON;
 PRAGMA journal_mode=WAL;
 PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS profile(id TEXT PRIMARY KEY,name TEXT NOT NULL,google_sub TEXT UNIQUE,region TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS session(id TEXT PRIMARY KEY,profile TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,csrf TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS shelf(owner TEXT NOT NULL REFERENCES profile(id) ON DELETE CASCADE,key TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('planned','watched')),rating INTEGER CHECK(rating IS NULL OR rating BETWEEN 1 AND 10),favorite INTEGER NOT NULL CHECK(favorite IN (0,1)),meta TEXT NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(owner,key));
 CREATE TABLE IF NOT EXISTS share(id_hash TEXT PRIMARY KEY,owner TEXT UNIQUE NOT NULL REFERENCES profile(id) ON DELETE CASCADE,snapshot TEXT NOT NULL,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS pending(state_hash TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,nonce TEXT NOT NULL,verifier TEXT NOT NULL,expires INTEGER NOT NULL);
 `);
 const movie=opts.catalog||catalog({token:opts.tmdbToken});
 const clientId=text(opts.googleId,300),secret=text(opts.googleSecret,300);
 const google=!!(clientId&&secret);
 let googleVerifier;
 const cookieName=secure?'__Host-continuity':'continuity';
 const limits=new Map();
 let lastClean=0;
 function background(){
  if(now()-lastClean<3600000)return;
  lastClean=now();
  db.prepare('DELETE FROM session WHERE expires < ?').run(now());
  db.prepare('DELETE FROM pending WHERE expires < ?').run(now());
  db.prepare('DELETE FROM share WHERE expires < ?').run(now());
  db.prepare('DELETE FROM profile WHERE google_sub IS NULL AND created < ? AND NOT EXISTS (SELECT 1 FROM session WHERE session.profile=profile.id)').run(now()-90*DAY);
 }
 function throttle(req,limit,group){
  // Do not trust client-provided forwarding headers. Behind a proxy this is an aggregate limit.
  const key=group+'|'+req.socket.remoteAddress,stamp=Math.floor(now()/60000);
  const entry=limits.get(key);
  if(!entry||entry.stamp!==stamp){if(limits.size>=3000)limits.delete(limits.keys().next().value);limits.set(key,{stamp,count:1});return;}
  if(++entry.count>limit)throw new Problem(429,'Too many requests. Try again in a minute.');
 }
 function headers(res){
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://image.tmdb.org; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  res.setHeader('Cache-Control','no-store');
  if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
 }
 function cookie(res,value,max){
  res.setHeader('Set-Cookie',cookieName+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+max+(secure?'; Secure':''));
 }
 function viewProfile(pid){return db.prepare('SELECT name,region,google_sub IS NOT NULL AS signed FROM profile WHERE id=?').get(pid);}
 function findSession(req){
  const raw=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);
  if(!raw||!validToken.test(raw))return null;
  return db.prepare('SELECT * FROM session WHERE id=? AND expires>?').get(digest(raw),now())||null;
 }
 function issue(res,profile){
  const raw=token(),id=digest(raw),csrf=token();
  db.prepare('INSERT INTO session VALUES(?,?,?,?)').run(id,profile,csrf,now()+90*DAY);
  cookie(res,raw,90*86400);
  return {id,profile,csrf};
 }
 function getProfile(req,res){
  const s=findSession(req);
  if(s)return s;
  throttle(req,30,'guest-account');
  const id=token(18);
  db.prepare('INSERT INTO profile VALUES(?,?,?,?,?)').run(id,'Film fan',null,'US',now());
  return issue(res,id);
 }
 function writeSession(req){
  const s=findSession(req);
  if(!s||req.headers.origin!==origin||!validToken.test(req.headers['x-csrf-token']||'')||!same(req.headers['x-csrf-token'],s.csrf))
   throw new Problem(403,'Refresh Continuity and try again');
  return s;
 }
 function shelf(owner){
  return db.prepare('SELECT * FROM shelf WHERE owner=? ORDER BY favorite DESC,rating DESC NULLS LAST,updated DESC,key ASC').all(owner)
   .map(({key,status,rating,favorite,meta,updated})=>({key,status,rating,favorite:!!favorite,item:JSON.parse(meta),updated}));
 }
 function send(res,obj,status=200){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(obj));
 }
 function redirect(res,target){res.writeHead(303,{Location:target});res.end();}
 async function verifiedGoogle(code,auth){
  if(opts.verifyGoogle)return opts.verifyGoogle(code,auth);
  const parameters=new URLSearchParams({
    grant_type:'authorization_code',code,client_id:clientId,client_secret:secret,
    redirect_uri:origin+'/auth/google/callback',code_verifier:auth.verifier
  });
  const result=await fetch('https://oauth2.googleapis.com/token',{method:'POST',body:parameters,redirect:'error',signal:AbortSignal.timeout(6000)});
  if(!result.ok)throw new Error('Google sign-in exchange failed');
  const {id_token}=await result.json();
  if(!id_token)throw new Error('Google did not return identity');
  // Verify via the published Google JWKS; the maintained JOSE library handles signature and claims.
  googleVerifier ||= import('jose').then(({createRemoteJWKSet,jwtVerify})=>{
   const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'),{timeoutDuration:5000});
   return id=>jwtVerify(id,keys,{algorithms:['RS256'],issuer:['https://accounts.google.com','accounts.google.com'],
    audience:clientId,requiredClaims:['iss','aud','sub','iat','exp','nonce'],maxTokenAge:'15 minutes',clockTolerance:30});
  });
  const {payload:claims}=await (await googleVerifier)(id_token);
  const audiences=Array.isArray(claims.aud)?claims.aud:[claims.aud];
  if((audiences.length>1||claims.azp!==undefined)&&claims.azp!==clientId)throw new Error('Unexpected authorized party');
  if(!same(claims?.nonce,auth.nonce)||!text(claims?.sub,255))throw new Error('Google identity did not match the sign-in request');
  return {sub:claims.sub,name:text(claims.name,64)||'Film fan'};
 }
 function linkGoogle(session,identity,res){
  if(!identity||!text(identity.sub,255))throw new Error('Invalid identity');
  db.exec('BEGIN IMMEDIATE');
  try {
   const current=db.prepare('SELECT * FROM profile WHERE id=?').get(session.profile);
   const prior=db.prepare('SELECT * FROM profile WHERE google_sub=?').get(identity.sub);
   if(current.google_sub&&current.google_sub!==identity.sub)throw new Error('Sign out before switching Google accounts');
   const owner=prior?.id||current.id;
   if(prior&&prior.id!==current.id){
    // Official account wins conflicts; retain both existing guest and account records up to the cap.
    const remaining=MAX-db.prepare('SELECT COUNT(*) AS n FROM shelf WHERE owner=?').get(prior.id).n;
    db.prepare(`
     INSERT OR IGNORE INTO shelf(owner,key,status,rating,favorite,meta,updated)
     SELECT ?,key,status,rating,favorite,meta,updated FROM shelf AS guest
     WHERE owner=? AND NOT EXISTS (SELECT 1 FROM shelf AS member WHERE member.owner=? AND member.key=guest.key)
     ORDER BY updated DESC,key LIMIT ?
    `).run(prior.id,current.id,prior.id,remaining);
    db.prepare('DELETE FROM profile WHERE id=?').run(current.id);
   }else if(!current.google_sub){
    db.prepare('UPDATE profile SET google_sub=?,name=CASE WHEN name=\'Film fan\' THEN ? ELSE name END WHERE id=?')
      .run(identity.sub,text(identity.name,64)||'Film fan',owner);
   }
   db.prepare('DELETE FROM session WHERE id=?').run(session.id);
   issue(res,owner);
   db.exec('COMMIT');
  }catch(e){db.exec('ROLLBACK');throw e;}
 }
 const listener=async(req,res)=>{
  headers(res);
  try{
   const {pathname:p,searchParams:q}=new URL(req.url,origin), method=req.method;
   if(method==='GET'&&p==='/healthz')return send(res,{ok:true});
   if(method==='GET'&&(Object.hasOwn(content,p)||/^\/share\/[A-Za-z0-9_-]{24}$/.test(p))){
    const [bytes,type]=content[p]||content['/'];res.writeHead(200,{'Content-Type':type});return res.end(bytes);
   }
   background();
   if(method==='GET'&&p==='/api/me'){
    const s=getProfile(req,res);return send(res,{profile:viewProfile(s.profile),csrf:s.csrf,features:{google,live:movie.live},countries,items:shelf(s.profile)});
   }
   if(method==='GET'&&p.startsWith('/api/public/')){
    throttle(req,120,'read');
    const id=p.slice('/api/public/'.length);
    const row=validShare.test(id)?db.prepare('SELECT snapshot,expires FROM share WHERE id_hash=? AND expires>?').get(digest(id),now()):null;
    if(!row)throw new Problem(404,'This shelf was revoked, expired or does not exist.');
    return send(res,{...JSON.parse(row.snapshot),expires:row.expires});
   }
   if(method==='GET'&&p==='/api/search'){
    throttle(req,100,'catalog');return send(res,await movie.search(text(q.get('q'),80)));
   }
   if(method==='GET'&&p.startsWith('/api/title/')){
    throttle(req,100,'catalog');
    const key=p.slice('/api/title/'.length);
    if(!itemKey.test(key))throw new Problem(404,'Title not found');
    const t=await movie.title(key);if(!t)throw new Problem(404,'Title not found');
    return send(res,t);
   }
   if(method==='GET'&&p.startsWith('/api/providers/')){
    throttle(req,100,'catalog');
    const key=p.slice('/api/providers/'.length),country=q.get('region')||'US';
    if(!itemKey.test(key)||!Object.hasOwn(countries,country))throw new Problem(400,'Select a valid title and region.');
    return send(res,await movie.providers(key,country));
   }
   if(method==='GET'&&p.startsWith('/api/guide/')){
    throttle(req,100,'catalog');
    const id=p.slice('/api/guide/'.length),mode=q.get('mode')||'release',s=findSession(req);
    if(!guideKey.test(id)||!['release','timeline'].includes(mode))throw new Problem(400,'Choose a valid collection and order.');
    const g=await movie.guide(id,mode,s?shelf(s.profile):[]);if(!g)throw new Problem(404,'Collection not found');
    return send(res,g);
   }
   if(method==='POST'&&p==='/api/profile'){
    const s=writeSession(req),{name,region}=await jsonBody(req);
    if(typeof name!=='string'||!text(name,64)||name.trim().length>64||!Object.hasOwn(countries,region))throw new Problem(400,'Choose a name and country.');
    db.prepare('UPDATE profile SET name=?,region=? WHERE id=?').run(name.trim(),region,s.profile);
    return send(res,{profile:viewProfile(s.profile)});
   }
   if(p.startsWith('/api/shelf/')&&['PUT','DELETE'].includes(method)){
    const s=writeSession(req),key=p.slice('/api/shelf/'.length);
    if(!itemKey.test(key))throw new Problem(400,'Invalid title');
    if(method==='DELETE'){db.prepare('DELETE FROM shelf WHERE owner=? AND key=?').run(s.profile,key);return send(res,{items:shelf(s.profile)});}
    const {status,rating,favorite}=await jsonBody(req);
    if(!['planned','watched'].includes(status)||!(rating===null||Number.isInteger(rating)&&rating>=1&&rating<=10)||typeof favorite!=='boolean'||(status==='planned'&&rating!==null))throw new Problem(400,'Use a valid status and a 1–10 rating for watched titles.');
    const row=db.prepare('SELECT meta FROM shelf WHERE owner=? AND key=?').get(s.profile,key);
    const item=row?JSON.parse(row.meta):await movie.title(key);
    if(!item)throw new Problem(404,'Title not found');
    if(!row&&db.prepare('SELECT COUNT(*) AS n FROM shelf WHERE owner=?').get(s.profile).n>=MAX)throw new Problem(409,'Your shelf is full.');
    db.prepare('INSERT INTO shelf VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,key) DO UPDATE SET status=excluded.status,rating=excluded.rating,favorite=excluded.favorite,updated=excluded.updated')
      .run(s.profile,key,status,rating,favorite?1:0,JSON.stringify(item),now());
    return send(res,{items:shelf(s.profile)});
   }
   if(p==='/api/share'&&['POST','DELETE'].includes(method)){
    const s=writeSession(req);
    if(method==='DELETE'){db.prepare('DELETE FROM share WHERE owner=?').run(s.profile);return send(res,{ok:true});}
    const {keys}=await jsonBody(req);
    if(!Array.isArray(keys)||!keys.length||keys.length>100||keys.some(k=>typeof k!=='string'||!itemKey.test(k)))throw new Problem(400,'Select 1–100 titles to share.');
    const scope=new Set(keys);
    const rows=shelf(s.profile).filter(x=>scope.has(x.key)&&x.status==='watched').map(({item,rating,favorite})=>({item:{key:item.key,title:item.title,poster:item.poster,year:item.year,kind:item.kind,theme:item.theme},rating,favorite}));
    if(rows.length!==scope.size)throw new Problem(400,'Only watched titles on your shelf can be shared.');
    const id=token(18),expires=now()+30*DAY;
    db.prepare('INSERT INTO share VALUES(?,?,?,?) ON CONFLICT(owner) DO UPDATE SET id_hash=excluded.id_hash,snapshot=excluded.snapshot,expires=excluded.expires')
      .run(digest(id),s.profile,JSON.stringify({name:viewProfile(s.profile).name,items:rows}),expires);
    return send(res,{path:'/share/'+id,expires},201);
   }
   if(method==='POST'&&p==='/api/logout'){
    const s=writeSession(req);db.prepare('DELETE FROM session WHERE id=?').run(s.id);cookie(res,'',0);return send(res,{ok:true});
   }
   if(method==='DELETE'&&p==='/api/profile'){
    const s=writeSession(req);db.prepare('DELETE FROM profile WHERE id=?').run(s.profile);cookie(res,'',0);return send(res,{ok:true});
   }
   if(p==='/api/auth/google'&&method==='POST'){
    if(!google)throw new Problem(503,'Google sign-in is not configured');
    const s=writeSession(req),state=token(),nonce=token(),verifier=token(48);
    throttle(req,15,'google');
    db.prepare('DELETE FROM pending WHERE session_id=?').run(s.id);
    db.prepare('INSERT INTO pending VALUES(?,?,?,?,?)').run(digest(state),s.id,nonce,verifier,now()+10*60000);
    const target=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    target.search=new URLSearchParams({client_id:clientId,redirect_uri:origin+'/auth/google/callback',response_type:'code',scope:'openid profile',state,nonce,
     code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
    return send(res,{url:target.toString()});
   }
   if(p==='/auth/google/callback'&&method==='GET'){
    const s=findSession(req),state=q.get('state')||'',code=text(q.get('code'),2048);
    if(!google||!s||!validToken.test(state)||!code)return redirect(res,'/?auth=failed');
    const auth=db.prepare('DELETE FROM pending WHERE state_hash=? AND session_id=? AND expires>? RETURNING *').get(digest(state),s.id,now());
    if(!auth)return redirect(res,'/?auth=failed');
    try{linkGoogle(s,await verifiedGoogle(code,auth),res);return redirect(res,'/?auth=ok');}
    catch{return redirect(res,'/?auth=failed');}
   }
   throw new Problem(404,'Not found');
  }catch(e){
   if(!res.headersSent)send(res,{error:e instanceof Problem?e.message:'Could not load this right now.'},e instanceof Problem?e.status:503);
   else res.end();
  }
 };
 const server=createServer({requestTimeout:20000,headersTimeout:8000,keepAliveTimeout:4000,maxHeaderSize:12000},listener);
 server.on('close',()=>db.close());
 return server;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 process.umask(0o077);
 const server=makeApp({
  origin:process.env.APP_ORIGIN||'http://localhost:8080',
  db:process.env.DB_PATH||'./data/continuity.sqlite',
  tmdbToken:process.env.TMDB_TOKEN||'',
  googleId:process.env.GOOGLE_CLIENT_ID||'',
  googleSecret:process.env.GOOGLE_CLIENT_SECRET||''
 });
 server.listen(Number(process.env.PORT||8080),process.env.BIND||'127.0.0.1',()=>console.log('Continuity listening'));
}
