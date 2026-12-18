import {authenticate,queueDiagnosticCategory} from '../../../../lib/server/queue/api';
import {seedPreview} from '../../../../lib/server/queue/neon';
import type {RequestHandler} from './$types';
export const POST:RequestHandler=async({request})=>{
 const owner=authenticate(request.headers.get('authorization'),process.env.WORKOUT_QUEUE_TOKEN,process.env.WORKOUT_QUEUE_OWNER_ID);
 const headers={'Cache-Control':'no-store','Content-Type':'application/json'};
 const preview=process.env.VERCEL_ENV==='preview';
 if(!owner){if(preview)console.info('queue-preview seed',401);return new Response('{"error":"UNAUTHORIZED"}',{status:401,headers});}
 try{await seedPreview(owner);if(preview)console.info('queue-preview seed',200);return new Response('{"synthetic":true}',{headers});}
 catch(error){if(preview)console.warn('queue-preview seed',503,queueDiagnosticCategory(error));return new Response('{"error":"BACKEND_UNAVAILABLE"}',{status:503,headers});}
};
