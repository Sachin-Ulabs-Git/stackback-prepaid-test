// job-tracking.ts - Helper functions for tracking BullMQ jobs in database

import { db } from "../../db.server";
import { scheduledJobsTable } from "../../../drizzle/schema";
import { eq, and, or, lt, desc, gte, lte, sql, count as drizzleCount } from "drizzle-orm";

// ==========================================
// TYPES
// ==========================================

export interface JobCreationData {
  job_id: string;
  job_type: "delivery" | "payg_email" | "payg_reminder" | "pause_check";
  shop: string;
  subscription_id?: number;
  subscription_code?: string;
  purchase_option?: "subscription" | "bundle";
  order_index?: number;
  delivery_number?: number;
  delivery_date?: Date;
  scheduled_to_run_at: Date;
  job_data?: any;
  reminder_type?: "first" | "second" | "pause_check";
  priority?: number;
  queue_name?: string;
}

// ==========================================
// JOB CREATION TRACKING
// ==========================================

/**
 * Track a new job being added to the queue
 */
export async function trackJobCreation(data: JobCreationData) {
  try {
    // Try to insert the job
    const insertResult = await db.insert(scheduledJobsTable).values({
      job_id: data.job_id,
      job_type: data.job_type,
      shop: data.shop,
      subscription_id: data.subscription_id || null,
      subscription_code: data.subscription_code || null,
      purchase_option: data.purchase_option || null,
      order_index: data.order_index !== undefined ? data.order_index : null,
      delivery_number: data.delivery_number !== undefined ? data.delivery_number : null,
      delivery_date: data.delivery_date || null,
      scheduled_at: new Date(),
      scheduled_to_run_at: data.scheduled_to_run_at,
      status: "pending",
      job_data: data.job_data || null,
      reminder_type: data.reminder_type || null,
      priority: data.priority || 1,
      queue_name: data.queue_name || null,
    })
    .onConflictDoNothing(); // Don't update on conflict, we'll handle it manually

    // Check if there was a conflict (job already exists)
    if (insertResult.rowCount === 0) {
      // Job already exists - update it ONLY if it's cancelled (from a previous pause)
      const updateResult = await db
        .update(scheduledJobsTable)
        .set({
          scheduled_at: new Date(),
          scheduled_to_run_at: data.scheduled_to_run_at,
          status: "pending",
          subscription_id: data.subscription_id || null,
          subscription_code: data.subscription_code || null,
          purchase_option: data.purchase_option || null,
          order_index: data.order_index !== undefined ? data.order_index : null,
          delivery_number: data.delivery_number !== undefined ? data.delivery_number : null,
          delivery_date: data.delivery_date || null,
          job_data: data.job_data || null,
          priority: data.priority || 1,
          queue_name: data.queue_name || null,
          updated_at: new Date(),
        })
        .where(
          and(
            eq(scheduledJobsTable.job_id, data.job_id),
            eq(scheduledJobsTable.status, "cancelled")
          )
        );

      if (updateResult.rowCount && updateResult.rowCount > 0) {
      } else {
      }
    } else {
    }
  } catch (error) {
    // Don't fail the job if tracking fails
  }
}

/**
 * Track multiple jobs at once (batch)
 */
export async function trackJobCreationBatch(jobs: JobCreationData[]) {
  try {
    const values = jobs.map(data => ({
      job_id: data.job_id,
      job_type: data.job_type,
      shop: data.shop,
      subscription_id: data.subscription_id || null,
      subscription_code: data.subscription_code || null,
      purchase_option: data.purchase_option || null,
      order_index: data.order_index !== undefined ? data.order_index : null,
      delivery_number: data.delivery_number !== undefined ? data.delivery_number : null,
      delivery_date: data.delivery_date || null,
      scheduled_at: new Date(),
      scheduled_to_run_at: data.scheduled_to_run_at,
      status: "pending",
      job_data: data.job_data || null,
      reminder_type: data.reminder_type || null,
      priority: data.priority || 1,
      queue_name: data.queue_name || null,
    }));

    await db.insert(scheduledJobsTable).values(values);

  } catch (error) {
  }
}

// ==========================================
// JOB EXECUTION TRACKING
// ==========================================

/**
 * Mark job as active (started processing)
 */
export async function markJobAsActive(jobId: string) {
  try {
    await db
      .update(scheduledJobsTable)
      .set({
        status: "active",
        started_at: new Date(),
        updated_at: new Date(),
      })
      .where(eq(scheduledJobsTable.job_id, jobId));

  } catch (error) {
  }
}

/**
 * Mark job as completed with result
 */
export async function markJobAsCompleted(jobId: string, result?: any) {
  try {
    const updateData: any = {
      status: "completed",
      completed_at: new Date(),
      result: result || null,
      queued_in_redis: false,
      updated_at: new Date(),
    };

    // If email was sent, store the message ID for SNS tracking
    if (result?.emailMessageId) {
      updateData.email_sent = true;
      updateData.email_message_id = result.emailMessageId;
    }

    await db
      .update(scheduledJobsTable)
      .set(updateData)
      .where(eq(scheduledJobsTable.job_id, jobId));

  } catch (error) {
  }
}

/**
 * Mark job as failed with error details
 */
export async function markJobAsFailed(
  jobId: string,
  error: Error,
  attemptNumber?: number
) {
  try {
    await db
      .update(scheduledJobsTable)
      .set({
        status: "failed",
        failed_at: new Date(),
        error_message: error.message,
        error_stack: error.stack || null,
        attempt_number: attemptNumber || 1,
        queued_in_redis: false,
        updated_at: new Date(),
      })
      .where(eq(scheduledJobsTable.job_id, jobId));

  } catch (trackError) {
  }
}

// ==========================================
// JOB RESCHEDULING TRACKING
// ==========================================

/**
 * Mark job as rescheduled and track the new job
 */
export async function markJobAsRescheduled(
  oldJobId: string,
  newJobId: string,
  newJobData: JobCreationData
) {
  try {
    // Mark old job as rescheduled
    await db
      .update(scheduledJobsTable)
      .set({
        status: "rescheduled",
        rescheduled_to_job_id: newJobId,
        queued_in_redis: false,
        updated_at: new Date(),
      })
      .where(eq(scheduledJobsTable.job_id, oldJobId));

    // Create new job entry with reference to old job
    await db.insert(scheduledJobsTable).values({
      job_id: newJobData.job_id,
      job_type: newJobData.job_type,
      shop: newJobData.shop,
      subscription_id: newJobData.subscription_id || null,
      subscription_code: newJobData.subscription_code || null,
      purchase_option: newJobData.purchase_option || null,
      order_index: newJobData.order_index !== undefined ? newJobData.order_index : null,
      delivery_number: newJobData.delivery_number !== undefined ? newJobData.delivery_number : null,
      delivery_date: newJobData.delivery_date || null,
      scheduled_at: new Date(),
      scheduled_to_run_at: newJobData.scheduled_to_run_at,
      status: "pending",
      job_data: newJobData.job_data || null,
      rescheduled_from_job_id: oldJobId,
      reminder_type: newJobData.reminder_type || null,
      priority: newJobData.priority || 1,
      queue_name: newJobData.queue_name || null,
    });

  } catch (error) {
  }
}

// ==========================================
// JOB CANCELLATION TRACKING
// ==========================================

/**
 * Mark a single job as cancelled
 */
export async function markJobAsCancelled(jobId: string, reason?: string) {
  try {
    await db
      .update(scheduledJobsTable)
      .set({
        status: "cancelled",
        cancelled_at: new Date(),
        queued_in_redis: false,
        cancellation_reason: reason || null,
        updated_at: new Date(),
      })
      .where(eq(scheduledJobsTable.job_id, jobId));

  } catch (error) {
  }
}

/**
 * Mark all pending jobs for a subscription as cancelled
 */
export async function cancelSubscriptionJobs(
  shop: string,
  subscriptionCode: string,
  reason?: string
) {
  try {
    const result = await db
      .update(scheduledJobsTable)
      .set({
        status: "cancelled",
        cancelled_at: new Date(),
        queued_in_redis: false,
        cancellation_reason: reason || null,
        updated_at: new Date(),
      })
      .where(
        and(
          eq(scheduledJobsTable.shop, shop),
          eq(scheduledJobsTable.subscription_code, subscriptionCode),
          eq(scheduledJobsTable.status, "pending")
        )
      );

    return result;
  } catch (error) {
  }
}

/**
 * Get all pending job IDs for a subscription (for Redis cleanup)
 */
export async function getPendingJobIds(
  shop: string,
  subscriptionCode: string
): Promise<string[]> {
  try {
    const jobs = await db
      .select({ job_id: scheduledJobsTable.job_id })
      .from(scheduledJobsTable)
      .where(
        and(
          eq(scheduledJobsTable.shop, shop),
          eq(scheduledJobsTable.subscription_code, subscriptionCode),
          eq(scheduledJobsTable.status, "pending")
        )
      );

    return jobs.map(job => job.job_id);
  } catch (error) {
    return [];
  }
}

// ==========================================
// REDIS CONFIRMATION & RECONCILIATION
// ==========================================

/**
 * Verify job exists in Redis, then mark queued_in_redis = true in DB
 */
export async function confirmJobQueued(jobId: string, queue: any) {
  try {
    const job = await queue.getJob(jobId);
    if (job) {
      await db
        .update(scheduledJobsTable)
        .set({ queued_in_redis: true, updated_at: new Date() })
        .where(eq(scheduledJobsTable.job_id, jobId));
    } else {
    }
  } catch (error) {
  }
}

/**
 * Get pending jobs that were confirmed in Redis but may have been lost
 */
export async function getOrphanedJobs() {
  try {
    const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
    return await db
      .select()
      .from(scheduledJobsTable)
      .where(
        and(
          eq(scheduledJobsTable.status, "pending"),
          eq(scheduledJobsTable.queued_in_redis, true),
          lt(scheduledJobsTable.updated_at, twoMinutesAgo)
        )
      );
  } catch (error) {
    return [];
  }
}

/**
 * Get pending jobs that were never confirmed in Redis (DB insert succeeded, queue.add may have failed)
 */
export async function getUnconfirmedJobs() {
  try {
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000);
    return await db
      .select()
      .from(scheduledJobsTable)
      .where(
        and(
          eq(scheduledJobsTable.status, "pending"),
          eq(scheduledJobsTable.queued_in_redis, false),
          lt(scheduledJobsTable.created_at, oneMinuteAgo)
        )
      );
  } catch (error) {
    return [];
  }
}

/**
 * Update reconciliation status for a job after a reconciliation check
 */
export async function updateReconciliationStatus(
  jobId: string,
  status: "confirmed" | "recovered" | "missing_data"
) {
  try {
    await db
      .update(scheduledJobsTable)
      .set({
        last_reconciled_at: new Date(),
        reconciliation_status: status,
        updated_at: new Date(),
      })
      .where(eq(scheduledJobsTable.job_id, jobId));
  } catch (error) {
  }
}

// ==========================================
// EMAIL TRACKING (FOR PAYG REMINDERS)
// ==========================================

/**
 * Mark email as sent for PAYG reminder jobs
 */
export async function markEmailAsSent(jobId: string, messageId: string) {
  try {
    await db
      .update(scheduledJobsTable)
      .set({
        email_sent: true,
        email_message_id: messageId,
        updated_at: new Date(),
      })
      .where(eq(scheduledJobsTable.job_id, jobId));

  } catch (error) {
  }
}

// ==========================================
// CLEANUP
// ==========================================

/**
 * Clean up old completed/cancelled jobs (retention policy)
 */
export async function cleanupOldJobs(retentionDays: number = 30) {
  try {
    const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

    const result = await db
      .delete(scheduledJobsTable)
      .where(
        and(
          or(
            eq(scheduledJobsTable.status, "completed"),
            eq(scheduledJobsTable.status, "cancelled")
          ),
          lt(scheduledJobsTable.completed_at, cutoffDate)
        )
      );

    return result;
  } catch (error) {
  }
}

// ==========================================
// JOB BROWSER QUERIES
// ==========================================

export interface JobListFilters {
  shop?: string;
  subscriptionCode?: string;
  status?: string;
  jobType?: string;
  dateFrom?: string;
  dateTo?: string;
  stuckOnly?: boolean;
  page?: number;
  pageSize?: number;
}

/**
 * List jobs with filters and pagination (for dashboard job browser)
 */
export async function listJobs(filters: JobListFilters) {
  try {
    const page = filters.page || 1;
    const pageSize = filters.pageSize || 50;
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);

    // Build WHERE conditions
    const conditions: any[] = [];
    if (filters.shop) {
      conditions.push(eq(scheduledJobsTable.shop, filters.shop));
    }
    if (filters.subscriptionCode) {
      conditions.push(eq(scheduledJobsTable.subscription_code, filters.subscriptionCode));
    }
    if (filters.status) {
      conditions.push(eq(scheduledJobsTable.status, filters.status));
    }
    if (filters.jobType) {
      conditions.push(eq(scheduledJobsTable.job_type, filters.jobType));
    }
    if (filters.dateFrom) {
      conditions.push(gte(scheduledJobsTable.scheduled_to_run_at, new Date(filters.dateFrom)));
    }
    if (filters.dateTo) {
      conditions.push(lte(scheduledJobsTable.scheduled_to_run_at, new Date(filters.dateTo)));
    }
    if (filters.stuckOnly) {
      conditions.push(eq(scheduledJobsTable.status, "pending"));
      conditions.push(lt(scheduledJobsTable.scheduled_to_run_at, fiveMinutesAgo));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Count query
    const countResult = await db
      .select({ total: drizzleCount() })
      .from(scheduledJobsTable)
      .where(whereClause);
    const totalCount = countResult[0]?.total || 0;

    // Data query (exclude heavy columns)
    const jobs = await db
      .select({
        id: scheduledJobsTable.id,
        job_id: scheduledJobsTable.job_id,
        job_type: scheduledJobsTable.job_type,
        shop: scheduledJobsTable.shop,
        subscription_id: scheduledJobsTable.subscription_id,
        subscription_code: scheduledJobsTable.subscription_code,
        purchase_option: scheduledJobsTable.purchase_option,
        order_index: scheduledJobsTable.order_index,
        delivery_number: scheduledJobsTable.delivery_number,
        delivery_date: scheduledJobsTable.delivery_date,
        scheduled_at: scheduledJobsTable.scheduled_at,
        scheduled_to_run_at: scheduledJobsTable.scheduled_to_run_at,
        status: scheduledJobsTable.status,
        started_at: scheduledJobsTable.started_at,
        completed_at: scheduledJobsTable.completed_at,
        failed_at: scheduledJobsTable.failed_at,
        cancelled_at: scheduledJobsTable.cancelled_at,
        error_message: scheduledJobsTable.error_message,
        attempt_number: scheduledJobsTable.attempt_number,
        max_attempts: scheduledJobsTable.max_attempts,
        priority: scheduledJobsTable.priority,
        queue_name: scheduledJobsTable.queue_name,
        rescheduled_from_job_id: scheduledJobsTable.rescheduled_from_job_id,
        rescheduled_to_job_id: scheduledJobsTable.rescheduled_to_job_id,
        created_at: scheduledJobsTable.created_at,
        updated_at: scheduledJobsTable.updated_at,
      })
      .from(scheduledJobsTable)
      .where(whereClause)
      .orderBy(desc(scheduledJobsTable.scheduled_to_run_at))
      .limit(pageSize)
      .offset((page - 1) * pageSize);

    return {
      jobs: jobs.map(job => ({
        ...job,
        isStuck: job.status === "pending" && job.scheduled_to_run_at && new Date(job.scheduled_to_run_at) < fiveMinutesAgo,
      })),
      totalCount,
      page,
      pageSize,
      totalPages: Math.ceil(totalCount / pageSize),
    };
  } catch (error) {
    return { jobs: [], totalCount: 0, page: 1, pageSize: 50, totalPages: 0 };
  }
}

/**
 * Count stuck jobs (pending + past scheduled time by 5+ minutes)
 */
export async function getStuckJobCount(): Promise<number> {
  try {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const result = await db
      .select({ total: drizzleCount() })
      .from(scheduledJobsTable)
      .where(
        and(
          eq(scheduledJobsTable.status, "pending"),
          lt(scheduledJobsTable.scheduled_to_run_at, fiveMinutesAgo)
        )
      );
    return result[0]?.total || 0;
  } catch (error) {
    return 0;
  }
}

/**
 * Get full job details including heavy columns (job_data, result, error_stack)
 */
export async function getJobDetails(jobId: string) {
  try {
    const rows = await db
      .select()
      .from(scheduledJobsTable)
      .where(eq(scheduledJobsTable.job_id, jobId))
      .limit(1);
    return rows[0] || null;
  } catch (error) {
    return null;
  }
}

// ==========================================
// STATISTICS
// ==========================================

/**
 * Get job statistics for a shop
 */
export async function getJobStats(shop: string) {
  try {
    const stats = await db
      .select({
        status: scheduledJobsTable.status,
        job_type: scheduledJobsTable.job_type,
      })
      .from(scheduledJobsTable)
      .where(eq(scheduledJobsTable.shop, shop));

    const summary = {
      pending: stats.filter(s => s.status === "pending").length,
      active: stats.filter(s => s.status === "active").length,
      completed: stats.filter(s => s.status === "completed").length,
      failed: stats.filter(s => s.status === "failed").length,
      cancelled: stats.filter(s => s.status === "cancelled").length,
      byType: {
        delivery: stats.filter(s => s.job_type === "delivery").length,
        payg_email: stats.filter(s => s.job_type === "payg_email").length,
        payg_reminder: stats.filter(s => s.job_type === "payg_reminder").length,
        pause_check: stats.filter(s => s.job_type === "pause_check").length,
      }
    };

    return summary;
  } catch (error) {
    return null;
  }
}
