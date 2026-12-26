// Caller owns the activated lease, connection and entire visitor transaction.
import { storeFormsReceiptIn } from '../../apps/bridge/src/forms-receipt.ts';

// For a future allocated observer. Run before commit on the same Test client.
// Return no visitor answers, credentials or destination.
export async function observeIn(db,receipt) {
  const result=await db.query(`SELECT r.form,r.status,j.state,r.writer::text AS xid,
    (q.key IS NOT NULL) AS job,(e.receipt IS NOT NULL) AS evidence
    FROM notice_trial.forms_received r
    JOIN live.attempts a ON a.receipt=r.receipt AND a.form=r.form AND a.xmin=r.xmin
    JOIN notice_trial.decisions d ON d.receipt=r.receipt AND d.xmin=r.xmin AND d.status=r.status
    JOIN notice_trial.journal j ON j.receipt=r.receipt AND j.xmin=r.xmin
    LEFT JOIN job_trial.jobs q ON q.key=r.job AND q.xmin=r.xmin
    LEFT JOIN notice_trial.evidence e ON e.job=q.key AND e.receipt=r.receipt AND e.xmin=r.xmin
    WHERE r.receipt=$1 AND r.writer=pg_current_xact_id() AND r.xmin=r.writer::xid`,[receipt]);
  if(result.rowCount!==1) throw Error('Missing receipt');
  const row=result.rows[0], queued=row.status==='queued';
  if(row.job!==queued||row.evidence!==queued||row.state!==(queued?'waiting':row.status)) throw Error('Incomplete receipt');
  return row;
}

export async function exerciseIn(db,attempt,taken,plan,lease) {
  const saved=await storeFormsReceiptIn(db,attempt,taken,plan,lease);
  const observed=await observeIn(db,taken.receipt);
  if(saved.status!==observed.status||observed.form!==attempt.form) throw Error('Decision mismatch');
  return observed;
}
