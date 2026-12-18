import {authenticate} from '../../../../lib/server/queue/api';
import {seedPreview} from '../../../../lib/server/queue/neon';
import type {RequestHandler} from './$types';
export const POST:RequestHandler=async({request})=>{
 const owner=authenticate(request.headers.get('authorization'),process.env.WORKOUT_QUEUE_TOKEN,process.env.WORKOUT_QUEUE_OWNER_ID);
 const headers={'Cache-Control':'no-store','Content-Type':'application/json'};
 if(!owner)return new Response('{"error":"UNAUTHORIZED"}',{status:401,headers});
 try{await seedPreview(owner);return new Response('{"synthetic":true}',{headers});}
 catch{return new Response('{"error":"BACKEND_UNAVAILABLE"}',{status:503,headers});}
};
