import { serveQueue } from '../../../lib/server/queue/api';
import { getQueueRepository } from '../../../lib/server/queue/neon';
import type {RequestHandler} from './$types';
const handle:RequestHandler=({request})=>serveQueue(request,{token:process.env.WORKOUT_QUEUE_TOKEN,owner:process.env.WORKOUT_QUEUE_OWNER_ID,repository:getQueueRepository});
export const GET=handle;
export const POST=handle;
