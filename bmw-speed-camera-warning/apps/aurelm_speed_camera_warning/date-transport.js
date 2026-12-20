'use strict';
// A single GET, with the same streaming interface as https.get on the head unit.
// Resolution stays in Node so the MGU uplink lease and DNS routing still apply.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),zlib=require('zlib');
const dns=require('dns'),spawn=require('child_process').spawn;
const EventEmitter=require('events'),PassThrough=require('stream').PassThrough;
const HASH=require('./date-client.json').sha256;

function unpack(dir){
 return new Promise((resolve,reject)=>{
  const src=fs.createReadStream(path.join(__dirname,'date-client.bin'));
  const inflate=zlib.createGunzip(),hash=crypto.createHash('sha256');
  const file=path.join(dir,'get'),dst=fs.createWriteStream(file,{flags:'wx',mode:448});
  let error=null,complete=false;
  function fail(e){if(error)return;error=e;src.destroy();inflate.destroy();dst.destroy();}
  src.on('error',fail);inflate.on('error',fail);dst.on('error',fail);
  inflate.on('data',b=>hash.update(b));
  dst.once('finish',()=>{complete=true;});
  dst.once('close',()=>{
   if(error||!complete||hash.digest('hex')!==HASH)return reject(Error('DATE_DOWNLOAD_CLIENT'));
   resolve(file);
  });
  src.pipe(inflate).pipe(dst);
 });
}
function session(dataDir){
 let dir=null,ready=null,closed=false;
 function cleanup(){
  if(!dir)return;
  try{fs.unlinkSync(path.join(dir,'get'));}catch(e){}
  try{fs.rmdirSync(dir);}catch(e){}
  dir=null;
 }
 function prepare(){
  if(closed)return Promise.reject(Error('DATE_DOWNLOAD_EXPIRED'));
  if(!ready){
   // A previous power cut may have left an unpacked helper in our private data directory.
   for(const name of fs.readdirSync(dataDir)){
    if(!/^\.date-get-[a-zA-Z0-9]{6}$/.test(name))continue;
    const prev=path.join(dataDir,name);
    try{
     const st=fs.lstatSync(prev);
     if(!st.isDirectory()||st.isSymbolicLink())continue;
     fs.unlinkSync(path.join(prev,'get'));fs.rmdirSync(prev);
    }catch(e){}
   }
   dir=fs.mkdtempSync(path.join(dataDir,'.date-get-'));
   ready=unpack(dir).catch(e=>{cleanup();ready=null;throw e;});
  }
  return ready;
 }
 return {get:createGet(prepare),close(){
  closed=true;if(ready)ready.then(cleanup,cleanup);
 }};
}
function createGet(prepare,lookup){
 return (options,callback,clock)=>{
  const req=new EventEmitter();
  let child,response,timer,timeout,onTimeout,done=false,head=Buffer.alloc(0),errCode='';
  function arm(){clearTimeout(timer);if(timeout&&!done)timer=setTimeout(onTimeout,timeout);}
  req.setTimeout=(ms,fn)=>{timeout=ms;onTimeout=fn;arm();return req;};
  req.destroy=()=>{
   if(done)return;
   done=true;clearTimeout(timer);
   if(child&&child.exitCode===null)child.kill();
   if(response)response.destroy();
  };
  function fail(e){if(!done){req.destroy();req.emit('error',e);}}
  function receive(b){
   if(done)return;
   arm();
   if(!response){
    head=Buffer.concat([head,b]);const i=head.indexOf(10);
    if(i>32768||i<0&&head.length>32768)return fail(Error('DATE_DOWNLOAD_HEADERS'));
    if(i<0)return;
    let meta;try{meta=JSON.parse(head.slice(0,i).toString());}catch(e){return fail(Error('DATE_DOWNLOAD_HEADERS'));}
    response=new PassThrough();response.statusCode=meta.Status;
    response.headers={location:meta.Location};
    if(meta.Length>=0)response.headers['content-length']=String(meta.Length);
    b=head.slice(i+1);head=null;callback(response);
   }
   if(!done&&b.length&&!response.write(b)){
    child.stdout.pause();response.once('drain',()=>child.stdout.resume());
   }
  }
  Promise.resolve().then(async()=>{
   if(options.protocol!=='https:'||!['github.com','raw.githubusercontent.com','release-assets.githubusercontent.com'].includes(options.hostname)||
      options.port&&Number(options.port)!==443||options.auth)throw Error('DATE_DOWNLOAD_TARGET');
   const ip=await new Promise((resolve,reject)=>(lookup||dns.lookup)(options.hostname,{family:0},(e,a)=>e?reject(e):resolve(a)));
   if(done)return;
   const file=await prepare();
   if(done)return;
   const input={Host:options.hostname,Path:options.path,IP:ip,Millis:clock()};
   child=spawn(file,[],{windowsHide:true,env:{GOMAXPROCS:'1'}});
   child.once('error',()=>fail(Error('DATE_DOWNLOAD_CLIENT')));child.stdin.on('error',fail);child.stdout.on('error',fail);
   child.stderr.on('data',b=>{errCode=(errCode+b.toString()).slice(0,100);});
   child.stdout.on('data',receive);
   child.once('close',code=>{
    if(done)return;
    if(code!==0||!response)return fail(Error(/^DATE_DOWNLOAD_(CERTIFICATE|CLOCK)$/.test(errCode.trim())?errCode.trim():'DATE_DOWNLOAD_TRANSFER'));
    done=true;clearTimeout(timer);response.end();
   });
   child.stdin.end(JSON.stringify(input));
  }).catch(fail);
  return req;
 };
}
module.exports={session,createGet};

