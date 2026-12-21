'use strict';
// Node 8 has no Resolver.setLocalAddress. For leases that require an
// explicit IPv4 source use a separate short-lived socket per lookup.
// Delegate unsupported names and truncated replies to the regular resolver.
const dgram=require('dgram'),crypto=require('crypto');
function query(host,family){
 const labels=host.toLowerCase().replace(/\.$/,'').split('.');
 if(host.length>253||!labels.every(s=>/^[a-z0-9_-]{1,63}$/.test(s)))return null;
 const h=Buffer.alloc(12);crypto.randomBytes(2).copy(h);h[2]=1;h[5]=1;
 return Buffer.concat([h].concat(labels.map(s=>Buffer.from(String.fromCharCode(s.length)+s)),Buffer.from([0,0,family===6?28:1,0,1])));
}
function parse(q,b,family){
 if(b.length<q.length||b.readUInt16BE(0)!==q.readUInt16BE(0)||b.readUInt16BE(4)!==1||
    (b[2]&0xfa)!==0x80||(b[3]&15)||!q.slice(12).equals(b.slice(12,q.length)))return null;
 function name(i){
  let end=0;
  const labels=[];
  for(let steps=0;steps<128&&i<b.length;steps++){
   const n=b[i++];
   if(!n)return {next:end||i,text:labels.join('.').toLowerCase()};
   if((n&192)===192){
    if(!end)end=i+1;
    const ptr=((n&63)<<8)|b[i];
    if(i>=b.length||ptr>=i-1)break;
    i=ptr;continue;
   }
   if(n>63||i+n>b.length)break;
   const label=b.toString('latin1',i,i+n);
   if(!/^[a-z0-9_-]+$/i.test(label))break;
   labels.push(label);i+=n;
  }
  throw Error('DNS_NAME');
 }
 let owner=name(12).text,off=q.length,ttl=300;
 const out=[];
 for(let i=0;i<b.readUInt16BE(6);i++){
  const n=name(off);off=n.next;
  const t=b.readUInt16BE(off),cl=b.readUInt16BE(off+2),life=b.readUInt32BE(off+4),len=b.readUInt16BE(off+8);
  const start=off+10;off=start+len;
  if(off>b.length)return null;
  if(n.text!==owner||cl!==1)continue;
  if(t===5&&!out.length){
   const alias=name(start);if(alias.next!==off)return null;
   owner=alias.text;ttl=Math.min(ttl,life);continue;
  }
  let address;
  if(family===4&&t===1&&len===4)address=Array.from(b.slice(start,off)).join('.');
  if(family===6&&t===28&&len===16)address=Array.from({length:8},(_,k)=>b.readUInt16BE(start+2*k).toString(16)).join(':');
  if(address)out.push({address,family,ttl:Math.min(ttl,life)});
 }
 return out.length?out:null;
}
function lookup(source,server,host,family,done){
 const q=query(host,family);
 if(!q)return done(null);
 let socket,closed=false;
 const timer=setTimeout(()=>finish(null),1700);
 function finish(list){
  if(closed)return;
  closed=true;clearTimeout(timer);
  if(socket)try{socket.close();}catch(e){}
  done(list);
 }
 try{
  socket=dgram.createSocket('udp4');
  socket.on('error',()=>finish(null));
  socket.on('message',(buf,peer)=>{
   if(closed||peer.port!==53||peer.address!==server||buf.length<2||buf.readUInt16BE(0)!==q.readUInt16BE(0))return;
   let list=null;
   try{list=parse(q,buf,family);}catch(e){}
   finish(list);
  });
  socket.bind(0,source,()=>{
   if(!closed)try{socket.send(q,53,server);}catch(e){finish(null);}
  });
 }catch(e){finish(null);}
}
module.exports={lookup,query,parse};
