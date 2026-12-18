import { serveQueue } from '../../../lib/server/queue/api';
import { getQueueRepository } from '../../../lib/server/queue/neon';
import type {RequestHandler} from './$types';
const handle:RequestHandler=async({request})=>{
 const preview=process.env.VERCEL_ENV==='preview';
 const response=await serveQueue(request,{token:process.env.WORKOUT_QUEUE_TOKEN,owner:process.env.WORKOUT_QUEUE_OWNER_ID,repository:getQueueRepository,diagnostic:preview?category=>console.warn('queue-preview backend',category):undefined});
 if(preview)console.info('queue-preview response',request.method==='GET'?'read':'write',response.status);
 return response;
};
export const GET=handle;
export const POST=handle;
