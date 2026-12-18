import {authenticate} from '../../../../lib/server/queue/api';
import {seedLive} from '../../../../lib/server/queue/neon';
import type {RequestHandler} from './$types';
export const POST:RequestHandler=async({request})=>{
 const owner=authenticate(request.headers.get('authorization'),process.env.WORKOUT_QUEUE_TOKEN,process.env.WORKOUT_QUEUE_OWNER_ID);
 const headers={'Cache-Control':'no-store','Content-Type':'application/json'};
 if(!owner)return new Response('{"error":"UNAUTHORIZED"}',{status:401,headers});
 if(process.env.VERCEL_ENV!=='production')return new Response('{"error":"NOT_AVAILABLE"}',{status:404,headers});
 try{await seedLive(owner);return new Response('{"initialized":true}',{headers});}
 catch{return new Response('{"error":"BACKEND_UNAVAILABLE"}',{status:503,headers});}
};
