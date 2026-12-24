'use strict';
// RFC 6238 TOTP (HMAC-SHA1 for interoperability), authenticated encryption, and one-time recovery codes.
const {randomBytes,createHmac,createCipheriv,createDecipheriv,timingSafeEqual,createHash}=require('node:crypto');
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes){
 let acc=0,bits=0,out='';
 for(const byte of bytes){acc=(acc<<8)|byte;bits+=8;while(bits>=5){bits-=5;out+=alphabet[(acc>>>bits)&31];}}
 if(bits)out+=alphabet[(acc<<(5-bits))&31];
 return out;
}
function decodeBase32(value){
 let acc=0,bits=0,out=[];
 for(const letter of value){const n=alphabet.indexOf(letter);if(n<0)throw Error('Invalid TOTP seed');acc=(acc<<5)|n;bits+=5;if(bits>=8){bits-=8;out.push((acc>>>bits)&255);}}
 return Buffer.from(out);
}
function totp(seed,step,digits=6){
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(step));
 const hmac=createHmac('sha1',decodeBase32(seed)).update(counter).digest();
 const i=hmac[hmac.length-1]&15;
 return String((hmac.readUInt32BE(i)&0x7fffffff)%10**digits).padStart(digits,'0');
}
function safeEqual(a,b){
 if(typeof a!=='string'||typeof b!=='string')return false;
 const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);
}
function matchStep(seed,code,lastStep=-1,now=Date.now()){
 if(typeof code!=='string'||!/^\d{6}$/.test(code))return null;
 const step=Math.floor(now/30000);
 let match=null;
 for(const candidate of [step-1,step,step+1]){
  if(candidate>=0&&safeEqual(totp(seed,candidate),code)&&candidate>Number(lastStep))match=candidate;
 }
 return match;
}
function encryptionKey(value=process.env.SQ_MFA_KEY){
 if(typeof value!=='string'||!/^[0-9a-f]{64}$/i.test(value))throw Object.assign(Error('Administrator MFA configuration is unavailable.'),{status:503});
 return Buffer.from(value,'hex');
}
function encryptSeed(seed,userId,key=encryptionKey()){
 const nonce=randomBytes(12);const cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.from('sq-mfa-v1:'+userId));
 const ciphertext=Buffer.concat([cipher.update(seed,'utf8'),cipher.final()]);
 return ['v1',nonce.toString('hex'),cipher.getAuthTag().toString('hex'),ciphertext.toString('hex')].join(':');
}
function decryptSeed(value,userId,key=encryptionKey()){
 if(typeof value!=='string'||!/^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]{64}$/.test(value))throw Error('Invalid encrypted seed');
 const [,nonce,tag,ciphertext]=value.split(':');
 const cipher=createDecipheriv('aes-256-gcm',key,Buffer.from(nonce,'hex'));cipher.setAAD(Buffer.from('sq-mfa-v1:'+userId));cipher.setAuthTag(Buffer.from(tag,'hex'));
 return Buffer.concat([cipher.update(Buffer.from(ciphertext,'hex')),cipher.final()]).toString('utf8');
}
const newSeed=()=>base32(randomBytes(20));
const recoveryHash=code=>createHash('sha256').update('sq-recovery-v1:'+code).digest('hex');
function newRecoveryCodes(){
 const codes=Array.from({length:10},()=>randomBytes(16).toString('hex').match(/.{1,8}/g).join('-'));
 return {codes,hashes:codes.map(code=>recoveryHash(code.replace(/-/g,'')))};
}
function recoveryIndex(code,hashes){
 if(typeof code!=='string'||!Array.isArray(hashes))return -1;
 const normalized=code.trim().toLowerCase().replace(/-/g,'');
 if(!/^[0-9a-f]{32}$/.test(normalized))return -1;
 const submitted=recoveryHash(normalized);let index=-1;
 for(let i=0;i<hashes.length;i++)if(safeEqual(submitted,hashes[i]))index=i;
 return index;
}
module.exports={base32,decodeBase32,totp,matchStep,newSeed,encryptSeed,decryptSeed,encryptionKey,newRecoveryCodes,recoveryIndex};
