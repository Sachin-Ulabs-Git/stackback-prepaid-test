// job-recovery.ts - Reconciliation system to detect and recover jobs lost from Redis
// Uses the persistent DB (scheduled_jobs table) as source of truth

import { shopQueueManager } from './shop-queue-manager';
import {
  getOrphanedJobs,
  getUnconfirmedJobs,
  confirmJobQueued,
  updateReconciliationStatus,
  markJobAsCancelled,
} from './job-tracking';

let reconciliationInterval: NodeJS.Timeout | null = null;

/**
 * Map DB job_type to BullMQ job name
 */
function getJobTypeName(jobType: string): string {
  switch (jobType) {
    case 'delivery': return 'scheduled-delivery';
    case 'payg_email': return 'pay-as-you-go-email';
    case 'payg_reminder': return 'pay-as-you-go-email';
    case 'pause_check': return 'pay-as-you-go-email';
    default: return 'scheduled-delivery';
  }
}

/**
 * Run reconciliation: check all pending DB jobs against Redis, recover any missing ones
 */
export async function reconcileJobs() {

  let recovered = 0;
  let confirmed = 0;
  let failedRecovery = 0;
  let totalChecked = 0;

  try {
    // Category 1: Jobs marked queued_in_redis=true — verify they're still there
    const orphanedJobs = await getOrphanedJobs();
    totalChecked += orphanedJobs.length;

    for (const job of orphanedJobs) {
      try {
        const queue = shopQueueManager.getQueue(job.shop);
        const existingJob = await queue.getJob(job.job_id);

        if (existingJob) {
          const state = await existingJob.getState();
          // Job exists in Redis — mark as confirmed
          await updateReconciliationStatus(job.job_id, 'confirmed');
          confirmed++;
          continue;
        }

        // Job missing from Redis — attempt recovery
        const jobData = job.job_data as any;
        if (!jobData) {
          await updateReconciliationStatus(job.job_id, 'missing_data');
          failedRecovery++;
          continue;
        }

        // Calculate delay: if scheduled_to_run_at is in the future, use remaining delay; otherwise 0
        const now = Date.now();
        const scheduledTime = new Date(job.scheduled_to_run_at).getTime();
        const delay = Math.max(scheduledTime - now, 0);

        const jobTypeName = getJobTypeName(job.job_type);

        await queue.add(jobTypeName, {
          ...jobData,
          _recovered: true,
        }, {
          delay,
          jobId: job.job_id,
          priority: job.priority || 1,
        });

        // Verify it actually landed in Redis
        const verifyJob = await queue.getJob(job.job_id);
        if (verifyJob) {
          await updateReconciliationStatus(job.job_id, 'recovered');
          recovered++;
        } else {
          await updateReconciliationStatus(job.job_id, 'missing_data');
          failedRecovery++;
        }
      } catch (error) {
        failedRecovery++;
      }
    }

    // Category 2: Jobs where DB insert succeeded but queue.add() never happened
    const unconfirmedJobs = await getUnconfirmedJobs();
    totalChecked += unconfirmedJobs.length;

    for (const job of unconfirmedJobs) {
      try {
        const jobData = job.job_data as any;
        if (!jobData) {
          // No job_data — can't reconstruct, cancel it
          await markJobAsCancelled(job.job_id, "missing_data");
          await updateReconciliationStatus(job.job_id, 'missing_data');
          failedRecovery++;
          continue;
        }

        const queue = shopQueueManager.getQueue(job.shop);
        const now = Date.now();
        const scheduledTime = new Date(job.scheduled_to_run_at).getTime();
        const delay = Math.max(scheduledTime - now, 0);

        const jobTypeName = getJobTypeName(job.job_type);

        await queue.add(jobTypeName, {
          ...jobData,
          _recovered: true,
        }, {
          delay,
          jobId: job.job_id,
          priority: job.priority || 1,
        });

        await confirmJobQueued(job.job_id, queue);
        await updateReconciliationStatus(job.job_id, 'recovered');
        recovered++;
      } catch (error) {
        failedRecovery++;
      }
    }

  } catch (error) {
  }

  return { totalChecked, confirmed, recovered, failedRecovery };
}

/**
 * Start the reconciliation loop (runs via setInterval, not BullMQ — survives Redis loss)
 */
export function startReconciliationLoop(intervalMs: number = 60 * 60 * 1000) {
  if (reconciliationInterval) {
    clearInterval(reconciliationInterval);
  }

  // Run once on startup after a brief delay (let queues initialize)
  setTimeout(() => {
    reconcileJobs().catch(err => console.error('[RECONCILER] Startup run failed:', err));
  }, 30_000);

  // Then run every hour
  reconciliationInterval = setInterval(() => {
    reconcileJobs().catch(err => console.error('[RECONCILER] Periodic run failed:', err));
  }, intervalMs);

}

/**
 * Stop the reconciliation loop (for graceful shutdown)
 */
export function stopReconciliationLoop() {
  if (reconciliationInterval) {
    clearInterval(reconciliationInterval);
    reconciliationInterval = null;
  }
}
