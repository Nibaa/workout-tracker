import { createHash, timingSafeEqual } from 'node:crypto';
import type {QueueRepository} from './repository.ts';

const digest=(s:string)=>createHash('sha256').update(s).digest();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function authenticate(header:string|null, token:string|undefined, owner:string|undefined):string|null {
 if(!token || token.length<32 || !owner || !uuid.test(owner) || !header?.startsWith('Bearer '))return null;
 return timingSafeEqual(digest(header.slice(7)),digest(token))?owner:null;
}
const headers={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'};
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
const conflicts=new Set(['STALE_REVISION','REQUEST_CONFLICT','DUPLICATE_SESSION','DUPLICATE_SET','DUPLICATE_BOUT','NO_MATCHING_SESSION','WRONG_SLOT','WRONG_BOUT','INACTIVE_PROGRAM','NO_RECOMMENDED_WORK','UNCONFIGURED_LOAD','PROGRAM_ALREADY_ACTIVE']);
const invalid=new Set(['INVALID_REQUEST','INVALID_ID','INVALID_NUMBER','INVALID_TECHNIQUE','INVALID_COMMAND','INVALID_SET','INVALID_TIME','INVALID_LOAD','INVALID_EXERCISE','CONFIRMATION_REQUIRED']);
export async function serveQueue(request:Request, options:{token?:string;owner?:string;repository:()=>QueueRepository;now?:()=>string;diagnostic?:(category:string)=>void}):Promise<Response>{
 const owner=authenticate(request.headers.get('authorization'),options.token,options.owner);
 if(!owner)return reply({error:'UNAUTHORIZED'},401);
 try{
  const now=(options.now??(()=>new Date().toISOString()))();
  if(request.method==='GET')return reply(await options.repository().read(owner,now));
  if(request.method!=='POST')return reply({error:'METHOD_NOT_ALLOWED'},405);
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))return reply({error:'UNSUPPORTED_MEDIA_TYPE'},415);
  const reader=request.body?.getReader(); if(!reader)return reply({error:'INVALID_REQUEST'},400);
  let length=0; const chunks:Uint8Array[]=[];
  for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>8192){await reader.cancel();return reply({error:'REQUEST_TOO_LARGE'},413);}chunks.push(value);}
  let input:unknown;try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{return reply({error:'INVALID_REQUEST'},400);}
  return reply(await options.repository().execute(owner,input,now));
 }catch(e){const code=e instanceof Error?e.message:'';
  if(conflicts.has(code))return reply({error:code},409);
  if(invalid.has(code))return reply({error:code},400);
  if(code==='NOT_CONFIGURED')return reply({error:code},404);
  options.diagnostic?.(queueDiagnosticCategory(e));
  return reply({error:'BACKEND_UNAVAILABLE'},503);
 }
}

/** Deliberately allowlisted diagnostic categories, never error message/stack or request data. */
export function queueDiagnosticCategory(error:unknown):string {
 const reason=error instanceof Error?error.message:'';
 if(reason==='QUEUE_BACKEND_DISABLED'||reason==='QUEUE_DATABASE_NOT_CONFIGURED')return reason;
 const code=typeof error==='object'&&error!==null&&'code' in error?error.code:undefined;
 if(typeof code==='string'&&['42P01','42501','3F000','28P01','08001','08006','ECONNREFUSED','ETIMEDOUT'].includes(code))return 'DB_'+code;
 return 'UNKNOWN_BACKEND_FAILURE';
}

