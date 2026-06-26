// app/services/queue/job-cleanup.ts
import { shopQueueManager } from "./shop-queue-manager";
import { getPendingJobIds, cancelSubscriptionJobs, cleanupOldJobs, markJobAsCancelled } from "./job-tracking";
import { destroyJobs } from "./shop-queue-manager";

// ==========================================
// REDIS JOB CLEANUP FUNCTIONS
// ==========================================

export async function clearSubscriptionJobs(
  shop: string,
  subscriptionCode: string,
  subscriptionDetailsJson: string,
  cancellationReason?: string,
) {
  console.log(`🧹 Clearing jobs for subscription: ${subscriptionCode}`);

  try {
    // Get the queue for this shop
    const queue = shopQueueManager.getQueue(shop);

    // Get pending job IDs from database
    const jobIds = await getPendingJobIds(shop, subscriptionCode);
    console.log(`🔍 Found ${jobIds.length} pending jobs in database`);

    let removedJobsCount = 0;

    // Remove jobs from Redis queue using database job IDs
    for (const jobId of jobIds) {
      try {
        await queue.remove(jobId);
        removedJobsCount++;
        console.log(`✅ Removed job from Redis: ${jobId}`);
      } catch (removeError) {
        console.error(`❌ Failed to remove job ${jobId}:`, removeError);
      }
    }

    // Mark all jobs as cancelled in database
    await cancelSubscriptionJobs(shop, subscriptionCode, cancellationReason);

    console.log(
      `🧹 Job cleanup complete: Removed ${removedJobsCount} scheduled delivery jobs`,
    );
    return removedJobsCount;
  } catch (error) {
    console.error("❌ Error during job cleanup:", error);
    throw error;
  }
}

export async function clearBundleJobs(
  shop: string,
  bundleCode: string,
  bundleDetailsJson: string,
  cancellationReason?: string,
) {
  console.log(`🧹 Clearing jobs for bundle: ${bundleCode}`);

  try {
    // Get the queue for this shop
    const queue = shopQueueManager.getQueue(shop);

    // Get pending job IDs from database
    const jobIds = await getPendingJobIds(shop, bundleCode);
    console.log(`🔍 Found ${jobIds.length} pending jobs in database`);

    let removedJobsCount = 0;

    // Remove jobs from Redis queue using database job IDs
    for (const jobId of jobIds) {
      try {
        await queue.remove(jobId);
        removedJobsCount++;
        console.log(`✅ Removed job from Redis: ${jobId}`);
      } catch (removeError) {
        console.error(`❌ Failed to remove job ${jobId}:`, removeError);
      }
    }

    // Mark all jobs as cancelled in database
    await cancelSubscriptionJobs(shop, bundleCode, cancellationReason);

    console.log(`✅ Cleared ${removedJobsCount} scheduled delivery jobs for bundle ${bundleCode}`);
  } catch (error) {
    console.error(`❌ Failed to clear bundle jobs:`, error);
    throw error;
  }
}

// ==========================================
// OLD JOB CLEANUP (30-DAY RETENTION)
// ==========================================

export async function cleanupOldCompletedJobs(retentionDays: number = 30) {
  console.log(`🧹 Cleaning up completed/cancelled jobs older than ${retentionDays} days`);

  try {
    await cleanupOldJobs(retentionDays);
    console.log(`✅ Old job cleanup complete`);
  } catch (error) {
    console.error(`❌ Failed to cleanup old jobs:`, error);
    throw error;
  }
}
