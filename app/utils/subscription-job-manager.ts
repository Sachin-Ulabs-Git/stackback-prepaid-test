// app/utils/subscription-job-manager.ts
// Unified manager for subscription job scheduling and cancellation
// Reduces complexity by encapsulating all job-related operations

import { clearSubscriptionJobs, clearBundleJobs } from "../services/queue/job-cleanup";
import { scheduleResumeJobs } from "./subscription-resume.server";
import { destroyJob, jobPrefix } from "../services/queue/shop-queue-manager";

// ==========================================
// TYPES
// ==========================================

export interface JobManagerConfig {
  shop: string;
  subscriptionId: number;
  subscriptionCode: string;
  subscriptionType: 'subscription' | 'bundle';
  customerEmail: string;
  timeline: any[];
}

export interface ScheduleResult {
  deliveryJobs: number;
  emailJobs: number;
}

// ==========================================
// SUBSCRIPTION JOB MANAGER CLASS
// ==========================================

/**
 * Unified manager for subscription job scheduling and cancellation.
 *
 * Handles:
 * - Clearing all jobs for a subscription (pause, reschedule)
 * - Clearing jobs for a specific delivery (edit completion)
 * - Scheduling all jobs after resume/reschedule
 * - Individual job destruction
 *
 * Usage:
 * ```typescript
 * const jobManager = new SubscriptionJobManager({
 *   shop, subscriptionId, subscriptionCode,
 *   subscriptionType: 'subscription',
 *   customerEmail: subscription.customerEmail,
 *   timeline: updatedTimeline
 * });
 *
 * await jobManager.clearAllJobs();
 * await jobManager.scheduleAllJobs();
 * ```
 */
export class SubscriptionJobManager {
  private shop: string;
  private subscriptionId: number;
  private subscriptionCode: string;
  private subscriptionType: 'subscription' | 'bundle';
  private customerEmail: string;
  private timeline: any[];
  private isBundle: boolean;

  constructor(config: JobManagerConfig) {
    this.shop = config.shop;
    this.subscriptionId = config.subscriptionId;
    this.subscriptionCode = config.subscriptionCode;
    this.subscriptionType = config.subscriptionType;
    this.customerEmail = config.customerEmail;
    this.timeline = config.timeline;
    this.isBundle = config.subscriptionType === 'bundle';
  }

  // ==========================================
  // CLEAR JOBS
  // ==========================================

  /**
   * Clear all jobs for this subscription
   * Used by: rescheduleOrder, pause actions
   */
  async clearAllJobs(cancellationReason?: string): Promise<number> {
    console.log(`🧹 [JobManager] Clearing all jobs for ${this.subscriptionType} ${this.subscriptionCode}`);

    try {
      const timelineJson = JSON.stringify(this.timeline);

      if (this.isBundle) {
        await clearBundleJobs(this.shop, this.subscriptionCode, timelineJson, cancellationReason);
      } else {
        await clearSubscriptionJobs(this.shop, this.subscriptionCode, timelineJson, cancellationReason);
      }

      console.log(`✅ [JobManager] All jobs cleared for ${this.subscriptionCode}`);
      return 0; // The underlying functions don't return count consistently
    } catch (error) {
      console.error(`❌ [JobManager] Error clearing jobs:`, error);
      throw error;
    }
  }

  /**
   * Clear jobs for a specific delivery
   * Used by: completeSubscriptionEdit (after payment)
   */
  async clearDeliveryJobs(deliveryIndex: number): Promise<void> {
    console.log(`🧹 [JobManager] Clearing jobs for delivery ${deliveryIndex}`);

    const maxReminders = 10;

    // Destroy delivery job
    const deliveryJobId = this.getDeliveryJobId(deliveryIndex);
    try {
      const result = await destroyJob(deliveryJobId);
      if (result.success) {
        console.log(`  ✅ Destroyed delivery job: ${deliveryJobId}`);
      }
    } catch (e) {
      // Job doesn't exist - fine
    }

    // Destroy reminder jobs (for PAYG)
    for (let reminderNum = 1; reminderNum <= maxReminders; reminderNum++) {
      const reminderJobId = this.getReminderJobId(deliveryIndex, reminderNum);
      try {
        const result = await destroyJob(reminderJobId);
        if (result.success) {
          console.log(`  ✅ Destroyed reminder ${reminderNum}: ${reminderJobId}`);
        }
      } catch (e) {
        // Job doesn't exist - fine
      }
    }

    // Destroy pause check job
    const pauseCheckJobId = this.getPauseCheckJobId(deliveryIndex);
    try {
      const result = await destroyJob(pauseCheckJobId);
      if (result.success) {
        console.log(`  ✅ Destroyed pause check job: ${pauseCheckJobId}`);
      }
    } catch (e) {
      // Job doesn't exist - fine
    }

    // Destroy email job
    const emailJobId = this.getEmailJobId(deliveryIndex);
    try {
      const result = await destroyJob(emailJobId);
      if (result.success) {
        console.log(`  ✅ Destroyed email job: ${emailJobId}`);
      }
    } catch (e) {
      // Job doesn't exist - fine
    }

    console.log(`✅ [JobManager] Delivery ${deliveryIndex} jobs cleared`);
  }

  // ==========================================
  // SCHEDULE JOBS
  // ==========================================

  /**
   * Schedule all jobs based on timeline
   * Used by: rescheduleOrder, resume actions
   */
  async scheduleAllJobs(): Promise<ScheduleResult> {
    console.log(`📅 [JobManager] Scheduling all jobs for ${this.subscriptionType} ${this.subscriptionCode}`);

    try {
      const result = await scheduleResumeJobs(this.shop, {
        subscriptionId: this.subscriptionId,
        subscriptionCode: this.subscriptionCode,
        customerEmail: this.customerEmail,
        timelineDetails: this.timeline,
        purchaseOption: this.subscriptionType,
      });

      console.log(`✅ [JobManager] Scheduled ${result.deliveryJobsCount} delivery jobs, ${result.emailJobsCount} email jobs`);

      return {
        deliveryJobs: result.deliveryJobsCount,
        emailJobs: result.emailJobsCount,
      };
    } catch (error) {
      console.error(`❌ [JobManager] Error scheduling jobs:`, error);
      throw error;
    }
  }

  /**
   * Clear and reschedule all jobs (atomic operation)
   * Common pattern: clear old jobs, then schedule new ones
   */
  async rescheduleAllJobs(): Promise<ScheduleResult> {
    console.log(`🔄 [JobManager] Rescheduling all jobs for ${this.subscriptionType} ${this.subscriptionCode}`);

    // Clear first
    await this.clearAllJobs();

    // Then schedule
    return this.scheduleAllJobs();
  }

  // ==========================================
  // UTILITY METHODS
  // ==========================================

  /**
   * Destroy a specific job by ID
   */
  async destroyJob(jobId: string): Promise<boolean> {
    try {
      const result = await destroyJob(jobId);
      return result.success;
    } catch (e) {
      return false;
    }
  }

  /**
   * Generate job ID for a delivery
   */
  getDeliveryJobId(deliveryIndex: number): string {
    return `${this.shop}-delivery-${jobPrefix(this.subscriptionType)}-${this.subscriptionCode}-${deliveryIndex}`;
  }

  /**
   * Generate job ID for a reminder
   */
  getReminderJobId(deliveryIndex: number, reminderNum: number): string {
    return `${this.shop}-payg-reminder-${reminderNum}-${jobPrefix(this.subscriptionType)}-${this.subscriptionCode}-${deliveryIndex}`;
  }

  /**
   * Generate job ID for pause check
   */
  getPauseCheckJobId(deliveryIndex: number): string {
    return `${this.shop}-payg-pause-check-${jobPrefix(this.subscriptionType)}-${this.subscriptionCode}-${deliveryIndex}`;
  }

  /**
   * Generate job ID for email
   */
  getEmailJobId(deliveryIndex: number): string {
    return `${this.shop}-payg-email-${this.subscriptionId}-${deliveryIndex}`;
  }

  /**
   * Update timeline reference (for when timeline is modified externally)
   */
  setTimeline(timeline: any[]): void {
    this.timeline = timeline;
  }
}
