// Bind once inside the paired host. The resolver cannot supply database credentials.
import { storeJob } from './job-store.ts';
import type { noticeWorker } from '../../../internal/plugin/form-notice-worker.mts';

export function formNoticeStore(address:Parameters<typeof storeJob>[0],clock:Parameters<typeof storeJob>[3]):
    Parameters<typeof noticeWorker>[0]['store'] {
  const fixed={...address};
  return (source,command)=>{
    if (source.stage!=='test'||command.role!=='worker'||
        !['recordSend','confirmed','uncertain'].includes(command.action)) throw Error('Unavailable');
    return storeJob(fixed,source,command,clock);
  };
}
