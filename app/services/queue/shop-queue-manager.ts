// app/services/queue/shop-queue-manager.ts
import { Queue, Worker, QueueEvents } from 'bullmq';
import { db } from '../../db.server';
import { subscribeTable, subscriptionDetailsTable, sessionTable, bundleDetailsTable, settingsTable, scheduledJobsTable } from '../../../drizzle/schema';
import { eq, and } from 'drizzle-orm';
import { createorders } from '../../utils/scheduler';
import { unauthenticated } from '../../shopify.server';
import { clearSubscriptionJobs, clearBundleJobs } from './job-cleanup';
import Redis from 'ioredis';
import {
  trackJobCreation,
  trackJobCreationBatch,
  markJobAsActive,
  markJobAsCompleted,
  markJobAsFailed,
  markJobAsRescheduled,
  markEmailAsSent,
  confirmJobQueued,
  getJobDetails,
} from './job-tracking';

// ==========================================
// REDIS CONNECTION CONFIG
// ==========================================

// Parse Redis connection from URL - no fallback to localhost.
// Exported so other BullMQ producers/workers (e.g. WhatsApp) share this ONE
// connection — it already encodes the prod ElastiCache TLS/cluster config from
// REDIS_URL and sets maxRetriesPerRequest: null. Never open a second connection.
export let redisConnection: Redis;
if (process.env.REDIS_URL) {
  // Create ioredis instance from URL - this is the correct way for BullMQ
  redisConnection = new Redis(process.env.REDIS_URL, {
    maxRetriesPerRequest: null, // Required for BullMQ Workers
  });
} else {
  console.error('❌ REDIS_URL environment variable is missing in shop-queue-manager');
  throw new Error('REDIS_URL environment variable is required');
}

// ==========================================
// JOB TYPES
// ==========================================

const JOB_TYPES = {
  PROCESS_WEBHOOK: 'process-webhook',
  SCHEDULED_DELIVERY: 'scheduled-delivery',
  BATCH_DELIVERIES: 'batch-deliveries',
  PAY_AS_YOU_GO_EMAIL: 'pay-as-you-go-email'
} as const;

/** Prefix for job IDs to prevent collisions between bundle and subscription codes */
export function jobPrefix(purchaseOption: string): string {
  return purchaseOption === 'bundle' ? 'bun' : 'sub';
}

// ==========================================
// HELPER FUNCTIONS
// ==========================================

/**
 * Convert timing config to milliseconds
 * @param timingConfig - Object with measure and unit (e.g., { measure: 24, unit: 'hours' })
 * @returns Duration in milliseconds
 */
function timingConfigToMs(timingConfig: { measure: number; unit: string }): number {
  const { measure, unit } = timingConfig;

  switch (unit) {
    case 'mins':
    case 'minutes':
      return measure * 60 * 1000;
    case 'hours':
      return measure * 60 * 60 * 1000;
    case 'days':
      return measure * 24 * 60 * 60 * 1000;
    case 'weeks':
      return measure * 7 * 24 * 60 * 60 * 1000;
    case 'months':
      return measure * 30 * 24 * 60 * 60 * 1000; // Approximate
    default:
      console.warn(`⚠️ Unknown timing unit: ${unit}, defaulting to hours`);
      return measure * 60 * 60 * 1000;
  }
}

/**
 * Subtract time from a date based on timing config
 * @param date - Date to modify (mutated)
 * @param timingConfig - Time to subtract
 */
function subtractTimeFromDate(date: Date, timingConfig: { measure: number; unit: string }): void {
  const { measure, unit } = timingConfig;

  switch (unit) {
    case 'mins':
    case 'minutes':
      date.setMinutes(date.getMinutes() - measure);
      break;
    case 'hours':
      date.setHours(date.getHours() - measure);
      break;
    case 'days':
      date.setDate(date.getDate() - measure);
      break;
    case 'weeks':
      date.setDate(date.getDate() - (measure * 7));
      break;
    case 'months':
      date.setMonth(date.getMonth() - measure);
      break;
    default:
      console.warn(`⚠️ Unknown timing unit: ${unit}, defaulting to hours`);
      date.setHours(date.getHours() - measure);
  }
}

// ==========================================
// SHOP QUEUE MANAGER CLASS
// ==========================================

class ShopQueueManager {
  private static instance: ShopQueueManager;
  private queues: Map<string, Queue> = new Map();
  private workers: Map<string, Worker> = new Map();
  private queueEvents: Map<string, QueueEvents> = new Map();
  private redisConnection = redisConnection;

  private constructor() {}

  static getInstance(): ShopQueueManager {
    if (!ShopQueueManager.instance) {
      ShopQueueManager.instance = new ShopQueueManager();
    }
    return ShopQueueManager.instance;
  }

  // ==========================================
  // QUEUE NAMING HELPERS
  // ==========================================

  private getQueueName(shop: string): string {
    // Sanitize shop name for queue naming - use consistent, reversible transformation
    const sanitizedShop = shop.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase();
    return `subscription-${sanitizedShop}`;
  }


  // ==========================================
  // GET OR CREATE QUEUE FOR SHOP
  // ==========================================

  getQueue(shop: string): Queue {
    const queueName = this.getQueueName(shop);
    
    if (!this.queues.has(queueName)) {
      
      const queue = new Queue(queueName, {
        connection: redisConnection,
        defaultJobOptions: {
          removeOnComplete: 50,
          removeOnFail: 100,
          attempts: 5, // Increased attempts for rate limit handling
          backoff: {
            type: 'exponential',
            delay: 5000, // Increased base delay for rate limits
          }
        }
      });
      
      this.queues.set(queueName, queue);
      
      // Create worker for this shop's queue
      this.createWorker(shop, queueName);
      
      // Create queue events for this shop's queue
      this.createQueueEvents(shop, queueName);
    }
    
    return this.queues.get(queueName)!;
  }

  // ==========================================
  // CREATE WORKER FOR SHOP QUEUE
  // ==========================================

  private createWorker(shop: string, queueName: string): Worker {
    
    const worker = new Worker(queueName, async (job) => {
      
      try {
        switch (job.name) {
          case JOB_TYPES.PROCESS_WEBHOOK:
            return await this.processWebhookJob(job, shop);

          case JOB_TYPES.SCHEDULED_DELIVERY:
            return await this.processScheduledDelivery(job, shop);

          case JOB_TYPES.BATCH_DELIVERIES:
            return await this.processBatchDeliveries(job, shop);

          case JOB_TYPES.PAY_AS_YOU_GO_EMAIL:
            return await this.processPayAsYouGoEmail(job, shop);

          default:
            throw new Error(`Unknown job type: ${job.name}`);
        }
      } catch (error) {
        console.error(`❌ [${shop}] Job ${job.id} failed:`, error);
        throw error;
      }
    }, {
      connection: redisConnection,
      concurrency: 1, // 1 concurrent job per shop to avoid rate limits
    });

    // Worker events
    worker.on('ready', () => {
    });

    worker.on('error', (error) => {
      console.error(`❌ [${shop}] Worker error:`, error);
    });

    this.workers.set(queueName, worker);
    return worker;
  }

  // ==========================================
  // CREATE QUEUE EVENTS FOR SHOP
  // ==========================================

  private createQueueEvents(shop: string, queueName: string): QueueEvents {
    const queueEvents = new QueueEvents(queueName, {
      connection: redisConnection
    });

    // Job completed — safety net to ensure DB is updated even if processor missed it
    queueEvents.on('completed', async ({ jobId, returnvalue }) => {
      try {
        const jobDetails = await getJobDetails(jobId);
        if (jobDetails && jobDetails.status !== 'completed') {
          console.warn(`⚠️ [EVENT SAFETY] Job ${jobId} completed in Redis but DB shows "${jobDetails.status}", fixing...`);
          await markJobAsCompleted(jobId, { _fixedByEventListener: true });
        }
      } catch (error) {
        console.error(`⚠️ [EVENT SAFETY] Failed to sync completion for ${jobId}:`, error);
      }
    });

    // Job failed — safety net to ensure DB is updated
    queueEvents.on('failed', async ({ jobId, failedReason }) => {
      console.error(`\n❌ [${shop}] Job ${jobId} failed: ${failedReason}`);
      try {
        const jobDetails = await getJobDetails(jobId);
        if (jobDetails && jobDetails.status !== 'failed' && jobDetails.status !== 'completed') {
          console.warn(`⚠️ [EVENT SAFETY] Job ${jobId} failed in Redis but DB shows "${jobDetails.status}", fixing...`);
          await markJobAsFailed(jobId, new Error(failedReason || 'Unknown failure'));
        }
      } catch (error) {
        console.error(`⚠️ [EVENT SAFETY] Failed to sync failure for ${jobId}:`, error);
      }
    });

    // Job progress
    queueEvents.on('progress', ({ jobId, data }) => {
    });

    this.queueEvents.set(queueName, queueEvents);
    return queueEvents;
  }

  // ==========================================
  // JOB PROCESSORS
  // ==========================================

  private async processWebhookJob(job: any, shop: string) {
    const { orderId, customerId, customerEmail } = job.data;
    
    
    const plans = await db
      .select()
      .from(subscribeTable)
      .where(eq(subscribeTable.shop, shop));
    
    
    await job.updateProgress(100);
    
    return {
      success: true,
      shop,
      orderId,
      plansFound: plans.length,
      processedAt: new Date().toISOString()
    };
  }

  private async processScheduledDelivery(job: any, shop: string) {
    const {
      subscriptionId,
      orderIndex,
      customerEmail,
      subscriptionCode,
      purchase_option
    } = job.data;

    const purchaseOption = purchase_option || 'subscription';
    const orderType = purchaseOption === 'bundle' ? 'Bundle' : 'Subscription';
    const jobId = job.id as string;


    // Mark job as active
    await markJobAsActive(jobId);

    try {
      await job.updateProgress(10);

      // Query database for latest timeline data WITH SHOP FILTER

      let orderDetails;

      if (purchaseOption === 'bundle') {
        // Query bundle details table
        const [bundle] = await db
          .select()
          .from(bundleDetailsTable)
          .where(
            and(
              eq(bundleDetailsTable.id, subscriptionId),
              eq(bundleDetailsTable.shop, shop)
            )
          )
          .limit(1);
        orderDetails = bundle;
      } else {
        // Query subscription details table
        const [subscription] = await db
          .select()
          .from(subscriptionDetailsTable)
          .where(
            and(
              eq(subscriptionDetailsTable.id, subscriptionId),
              eq(subscriptionDetailsTable.shop, shop)
            )
          )
          .limit(1);
        orderDetails = subscription;
      }

      if (!orderDetails) {
        throw new Error(`${orderType} ${subscriptionId} not found for shop ${shop}`);
      }

      // Rename for compatibility with rest of code
      const subscription = orderDetails;
      
      let timelineDetails = [];
      try {
        timelineDetails = JSON.parse(subscription.details || "[]");
      } catch (parseError) {
        throw new Error(`Failed to parse timeline details: ${parseError.message}`);
      }
      
      const deliveryData = timelineDetails[orderIndex];
      
      if (!deliveryData) {
        throw new Error(`Timeline entry not found for orderIndex ${orderIndex}`);
      }
      
      if (deliveryData.status === 1) {
        return {
          success: true,
          shop,
          subscriptionId,
          subscriptionCode,
          orderIndex,
          deliveryProcessed: false,
          alreadyCompleted: true,
          processedAt: new Date().toISOString()
        };
      }
      
      await job.updateProgress(25);


      // ✅ CHECK IF ORDER HAS BEEN RESCHEDULED TO FUTURE
      // Both PREPAID and PAYG delivery jobs (after payment) should check if it's too early to create the order
      const deliveryDate = new Date(deliveryData.datetime);
      const now = new Date();

      // Fetch settings to get time_to_delivery configuration
      const [settings] = await db
        .select()
        .from(settingsTable)
        .where(eq(settingsTable.shop, shop))
        .limit(1);

      const timingConfigs = settings?.timing_configs as any;
      const timeToDelivery = timingConfigs?.time_to_delivery || { measure: 7, unit: 'days' };

      // Calculate when job SHOULD run: delivery_date - time_to_delivery
      const jobExecutionTime = new Date(deliveryDate);

      switch (timeToDelivery.unit) {
        case 'mins':
        case 'minutes':
          jobExecutionTime.setMinutes(jobExecutionTime.getMinutes() - timeToDelivery.measure);
          break;
        case 'hours':
          jobExecutionTime.setHours(jobExecutionTime.getHours() - timeToDelivery.measure);
          break;
        case 'days':
          jobExecutionTime.setDate(jobExecutionTime.getDate() - timeToDelivery.measure);
          break;
        case 'weeks':
          jobExecutionTime.setDate(jobExecutionTime.getDate() - (timeToDelivery.measure * 7));
          break;
        case 'months':
          jobExecutionTime.setMonth(jobExecutionTime.getMonth() - timeToDelivery.measure);
          break;
        default:
          jobExecutionTime.setDate(jobExecutionTime.getDate() - 7); // Default to 7 days
      }

      // Check if it's too early to create the order (job execution time is in future)
      if (jobExecutionTime > now) {
        const delay = jobExecutionTime.getTime() - now.getTime();
        const delayMinutes = Math.round(delay / 1000 / 60);

        console.log(`🔄 [${shop}] Auto-reschedule triggered for delivery #${orderIndex + 1}: job should run at ${jobExecutionTime.toISOString()}, currently ${now.toISOString()} (${delayMinutes} minutes early)`);

        // Create a rescheduled job with unique jobId
        const rescheduledJobId = `${shop}-delivery-${jobPrefix(deliveryData.purchase_option || 'subscription')}-${subscriptionCode}-${orderIndex}-rescheduled-${Date.now()}`;

        // Create a new job with correct timing
        const newJob = await this.getQueue(shop).add(JOB_TYPES.SCHEDULED_DELIVERY, {
          shop,
          subscriptionId,
          subscriptionCode,
          customerEmail,
          orderIndex,
          purchase_option: deliveryData.purchase_option || 'subscription',
          scheduledFor: deliveryData.datetime,
        }, {
          delay: delay,
          priority: 2,
          jobId: rescheduledJobId,
        });

        // Track rescheduling in database
        const originalJobId = job.id as string;
        await markJobAsRescheduled(originalJobId, rescheduledJobId, {
          job_id: rescheduledJobId,
          job_type: 'delivery',
          shop: shop,
          subscription_id: subscriptionId,
          subscription_code: subscriptionCode,
          purchase_option: deliveryData.purchase_option || 'subscription',
          order_index: orderIndex,
          delivery_number: orderIndex, // orderIndex already matches deliveryNumber in timeline
          delivery_date: deliveryDate,
          scheduled_to_run_at: jobExecutionTime, // Correct time: delivery_date - time_to_delivery
          priority: 2,
          queue_name: `${shop}-queue`,
        });

        return {
          success: true,
          subscriptionId,
          subscriptionCode,
          orderIndex,
          deliveryProcessed: false,
          rescheduled: true,
          originalScheduledFor: job.data.scheduledFor,
          newScheduledFor: deliveryData.datetime,
          jobExecutionTime: jobExecutionTime.toISOString(),
          newJobId: newJob.id,
          processedAt: new Date().toISOString()
        };
      }
      
      // ✅ FIXED: Pass shop parameter and purchase_option to createorders

      try {
        const orderResult = await createorders(
          customerEmail,
          deliveryData,
          subscriptionId,
          shop,
          purchaseOption,
          orderIndex
        );
        
        await job.updateProgress(75);
        
        if (orderResult.success) {
          await job.updateProgress(100);

          // Mark job as completed in database
          await markJobAsCompleted(jobId, {
            orderId: orderResult.order?.id,
            orderName: orderResult.order?.name,
            orderSummary: orderResult.summary,
            processedAt: new Date().toISOString(),
          });

          // Admin notification
          try {
            const { createAdminNotification } = await import("../admin-notifications.server");
            await createAdminNotification(shop, 'push_to_shopify_success', {
              delivery_number: orderIndex,
              customer_name: subscription?.customer || '',
              order_name: orderResult.order?.name || '',
              subscription_id: subscriptionId,
              is_bundle: purchaseOption === 'bundle',
            });
          } catch (_) {}

          return {
            success: true,
            shop,
            subscriptionId,
            subscriptionCode,
            orderIndex,
            deliveryProcessed: true,
            orderCreated: true,
            shopifyOrderId: orderResult.order?.id,
            shopifyOrderName: orderResult.order?.name,
            orderSummary: orderResult.summary,
            processedAt: new Date().toISOString()
          };
        } else {
          await job.updateProgress(100);
          throw new Error(`Order creation failed: ${orderResult.error}`);
        }
      } catch (error: any) {
        await job.updateProgress(100);
        
        // Check if this is a rate limit error
        const isRateLimitError = error.message?.includes('Too many attempts') || 
                               error.message?.includes('rate limit') ||
                               error.message?.includes('throttle');
        
        if (isRateLimitError) {
          console.warn(`⚠️ [${shop}] Rate limit detected for job ${job.id}, will retry with exponential backoff`);
          // Let BullMQ handle retries with exponential backoff
          throw new Error(`Rate limit exceeded: ${error.message}`);
        } else {
          console.error(`❌ [${shop}] Order creation failed with non-rate-limit error:`, error.message);
          throw new Error(`Order creation failed: ${error.message}`);
        }
      }
      
    } catch (error) {
      console.error(`❌ [${shop}] Error in processScheduledDelivery:`, {
        subscriptionId,
        subscriptionCode,
        orderIndex,
        error: error.message
      });

      // Admin notification
      try {
        const { createAdminNotification } = await import("../admin-notifications.server");
        await createAdminNotification(shop, 'push_to_shopify_failed', {
          delivery_number: orderIndex,
          reason: error?.message || 'Unknown error',
          customer_name: '',
          subscription_id: subscriptionId,
          is_bundle: purchaseOption === 'bundle',
        });
      } catch (_) {}

      // Mark job as failed in database
      await markJobAsFailed(jobId, error, job.attemptsMade + 1);

      await job.updateProgress(100);
      throw error;
    }
  }

  /**
   * Calculate dynamic reminder schedule for PAYG deliveries
   * @param deliveryDate - The delivery date
   * @param timeToDelivery - Time before delivery to create order
   * @param paygReminder - Window before order creation for reminders
   * @param reminderGap - Gap between each reminder
   * @returns Reminder schedule with times and counts
   */
  private calculateReminderSchedule(
    deliveryDate: Date,
    timeToDelivery: { measure: number; unit: string },
    paygReminder: { measure: number; unit: string },
    reminderGap: { measure: number; unit: string }
  ) {
    // 1. Calculate first reminder time: delivery - time_to_delivery - payg_reminder
    const firstReminderTime = new Date(deliveryDate);
    subtractTimeFromDate(firstReminderTime, timeToDelivery);
    subtractTimeFromDate(firstReminderTime, paygReminder);

    // 2. Calculate number of reminders
    const paygReminderMs = timingConfigToMs(paygReminder);
    const reminderGapMs = timingConfigToMs(reminderGap);
    const numberOfReminders = Math.max(1, Math.floor(paygReminderMs / reminderGapMs) + 1);

    // 3. Build reminder schedule
    const reminderSchedule: Date[] = [];
    for (let i = 0; i < numberOfReminders; i++) {
      const reminderTime = new Date(firstReminderTime.getTime() + (reminderGapMs * i));
      reminderSchedule.push(reminderTime);
    }

    // 4. Pause check on delivery date (NOT delivery - time_to_delivery)
    const pauseCheckTime = new Date(deliveryDate);

    return {
      firstReminderTime,
      pauseCheckTime,
      numberOfReminders,
      reminderSchedule
    };

    // Note: Order creation timing handled by scheduleSingleDeliveryJob() after payment
  }

  private async processBatchDeliveries(job: any, shop: string) {
    const { deliveries } = job.data;


    const results = [];

    for (let i = 0; i < deliveries.length; i++) {
      const delivery = deliveries[i];

      results.push({
        subscriptionCode: delivery.subscriptionCode,
        orderIndex: delivery.orderIndex,
        processed: true
      });

      await job.updateProgress(Math.round(((i + 1) / deliveries.length) * 100));
    }

    return {
      success: true,
      shop,
      batchSize: deliveries.length,
      results,
      processedAt: new Date().toISOString()
    };
  }

  private async handlePaymentReminder(
    job: any,
    shop: string,
    admin: any,
    subscription: any,
    subscriptionId: number,
    timelineDetails: any[],
    deliveryIndex: number,
    deliveryData: any,
    customerEmail: string,
    subscriptionCode: string,
    reminderType: 'pause_check',
    purchaseOption: 'subscription' | 'bundle',
    detailsTable: any,
    pauseCheckConfig?: { measure: number; unit: string }
  ) {
    const orderType = purchaseOption === 'bundle' ? 'Bundle' : 'Subscription';

    // Check if order has been fulfilled (status === 1)
    // NOTE: Don't check reminder_status - edits can be paid while scheduler reminder is still pending
    if (deliveryData.status === 1) {
      return {
        success: true,
        skipped: true,
        reason: "Order already fulfilled",
        deliveryIndex,
        reminderType
      };
    }

    // ✅ PAUSE CHECK: Pause order if still not paid (reminder handling moved to main function)
    if (reminderType === 'pause_check') {
      const timingDescription = pauseCheckConfig
        ? `${pauseCheckConfig.measure} ${pauseCheckConfig.unit}`
        : '48 hours';

      // ✅ CHECK: If payment already received, skip pausing
      if (deliveryData.first_payment === true) {
        console.log(`⏭️ [PAUSE CHECK] Skipping pause - payment already received for delivery #${deliveryIndex + 1}`);
        return {
          success: true,
          reminderType: 'pause_check',
          subscriptionPaused: false,
          reason: 'Payment already completed',
          deliveryIndex,
          processedAt: new Date().toISOString()
        };
      }

      // Update status to paused based on order type
      console.log(`⏸️ Pausing ${purchaseOption} ${subscriptionId}`);

      if (purchaseOption === 'bundle') {
        await db
          .update(detailsTable)
          .set({
            status: 'paused',
            paused_at: new Date().toISOString(),
            pause_reason: `Payment not received for delivery #${deliveryIndex + 1} after ${timingDescription}`
          })
          .where(and(
            eq(detailsTable.id, subscriptionId),
            eq(detailsTable.shop, shop)
          ));
      } else {
        await db
          .update(detailsTable)
          .set({
            planStatus: 'paused',
            paused_at: new Date().toISOString(),
            pause_reason: `Payment not received for delivery #${deliveryIndex + 1} after ${timingDescription}`
          })
          .where(and(
            eq(detailsTable.id, subscriptionId),
            eq(detailsTable.shop, shop)
          ));
      }

      // Admin notification
      try {
        const { createAdminNotification } = await import("../admin-notifications.server");
        await createAdminNotification(shop, 'payg_payment_overdue', {
          delivery_number: deliveryIndex + 1,
          customer_name: subscription?.customer || '',
          amount: deliveryData?.totalAmount || deliveryData?.price || 0,
          currency: deliveryData?.currency || 'USD',
          subscription_id: subscriptionId,
        });
      } catch (_) {}

      // Clear all scheduled jobs for this paused subscription/bundle
      try {
        if (purchaseOption === 'bundle') {
          await clearBundleJobs(shop, subscriptionCode, JSON.stringify(timelineDetails), "payg_non_payment");
        } else {
          await clearSubscriptionJobs(shop, subscriptionCode, JSON.stringify(timelineDetails), "payg_non_payment");
        }
      } catch (jobError) {
        console.error(`⚠️ [${shop}] Failed to clear scheduled jobs:`, jobError);
        // Don't throw - subscription is already paused
      }

      // Send pause notification via dispatcher
      const { dispatchNotification } = await import("../notification-dispatcher.server");
      const { resolvePlanName } = await import("../notifications/plan-name.server");
      const emailResult = await dispatchNotification('pause_confirm', shop, {
        subscriptionId,
        customerData: {
          email: customerEmail,
          name: subscription.customer || "Customer",
          firstName: (subscription.customer || "Customer").split(" ")[0],
        },
        pauseData: {
          planName: await resolvePlanName(shop, {
            subscriptionId,
            isBundle: purchaseOption === 'bundle',
            deliveryData,
            code: subscriptionCode,
          }),
          paymentMode: "pay_as_you_go",
          actor: "merchant" as const,
        },
        subscriptionType: purchaseOption,
      });

      if (!emailResult.success) {
        console.error(`⚠️ [${shop}] Failed to send pause notification: ${emailResult.error}`);
      }

      // Update timeline with pause info
      deliveryData.subscription_paused_at = new Date().toISOString();
      deliveryData.pause_reason = `Payment not received after ${timingDescription}`;
      timelineDetails[deliveryIndex] = deliveryData;

      await db
        .update(detailsTable)
        .set({ details: JSON.stringify(timelineDetails) })
        .where(eq(detailsTable.id, subscriptionId));

      return {
        success: true,
        reminderType: 'pause_check',
        subscriptionPaused: true,
        pauseNotificationSent: emailResult.success,
        deliveryIndex,
        processedAt: new Date().toISOString()
      };
    }
  }

  private async processPayAsYouGoEmail(job: any, shop: string) {
    const {
      subscriptionId,
      deliveryIndex,
      customerEmail,
      subscriptionCode,
      deliveryDate,
      productTitle,
      variantId,
      productId,
      price,
      freebieIds,
      additionalProducts,
      bundle_products,
      purchase_option,
      reminderType = 'reminder', // 'reminder' or 'pause_check'
      reminderNumber = 1,
      totalReminders = 1
    } = job.data;

    const purchaseOption = purchase_option || 'subscription';
    const orderType = purchaseOption === 'bundle' ? 'Bundle' : 'Subscription';


    // Mark job as active in database
    const jobId = job.id as string;
    await markJobAsActive(jobId);

    try {
      await job.updateProgress(10);

      // 1. Get admin API context
      const { admin } = await unauthenticated.admin(shop);

      await job.updateProgress(20);

      // 2. Query database for fresh data based on order type
      let orderDetails;
      const detailsTable = purchaseOption === 'bundle' ? bundleDetailsTable : subscriptionDetailsTable;

      if (purchaseOption === 'bundle') {
        const [bundle] = await db
          .select()
          .from(bundleDetailsTable)
          .where(
            and(
              eq(bundleDetailsTable.id, subscriptionId),
              eq(bundleDetailsTable.shop, shop)
            )
          )
          .limit(1);
        orderDetails = bundle;
      } else {
        const [subscription] = await db
          .select()
          .from(subscriptionDetailsTable)
          .where(
            and(
              eq(subscriptionDetailsTable.id, subscriptionId),
              eq(subscriptionDetailsTable.shop, shop)
            )
          )
          .limit(1);
        orderDetails = subscription;
      }

      if (!orderDetails) {
        throw new Error(`${orderType} ${subscriptionId} not found for shop ${shop}`);
      }

      // Rename for compatibility with rest of code
      const subscription = orderDetails;

      // Fetch settings for timing configurations
      const [settings] = await db
        .select()
        .from(settingsTable)
        .where(eq(settingsTable.shop, shop))
        .limit(1);

      const timingConfigs = settings?.timing_configs as any;
      const reminderInterval = timingConfigs?.reminder_interval || { measure: 24, unit: 'hours' };
      const pauseCheck = timingConfigs?.pause_check || { measure: 48, unit: 'hours' };

      // Check if order is already paused or cancelled
      const isPausedOrCancelled = purchaseOption === 'bundle'
        ? subscription.status === 'paused' || subscription.status === 'cancelled'
        : subscription.planStatus === 'paused' || subscription.planStatus === 'cancelled';

      if (isPausedOrCancelled) {
        const status = purchaseOption === 'bundle'
          ? subscription.status
          : subscription.planStatus;

        const result = {
          success: false,
          skipped: true,
          reason: `${orderType} is ${status}`,
          deliveryIndex
        };

        // Mark job as completed (skipped)
        await markJobAsCompleted(jobId, result);

        return result;
      }

      let timelineDetails = [];
      try {
        timelineDetails = JSON.parse(subscription.details || "[]");
      } catch (parseError) {
        throw new Error(`Failed to parse timeline details: ${parseError.message}`);
      }

      const deliveryData = timelineDetails[deliveryIndex];

      if (!deliveryData) {
        throw new Error(`Timeline entry not found for deliveryIndex ${deliveryIndex}`);
      }

      // 3. ✅ AUTO-RESCHEDULE CHECK: If delivery date changed, reschedule all future jobs
      const deliveryDate = new Date(deliveryData.datetime);
      const now = new Date();

      // Reuse settings already fetched above
      const timeToDelivery = timingConfigs?.time_to_delivery || { measure: 7, unit: 'days' };
      const paygReminder = timingConfigs?.payg_reminder || { measure: 1, unit: 'days' };
      const reminderGap = timingConfigs?.reminder_gap || timingConfigs?.reminder_interval || { measure: 24, unit: 'hours' };

      // Calculate when THIS specific job should run based on current delivery date
      const schedule = this.calculateReminderSchedule(
        deliveryDate,
        timeToDelivery,
        paygReminder,
        reminderGap
      );

      let correctExecutionTime: Date;

      if (reminderType === 'reminder') {
        // This is a reminder job - get the correct time for this reminder number
        correctExecutionTime = schedule.reminderSchedule[reminderNumber - 1];
      } else if (reminderType === 'pause_check') {
        // This is pause check - should run on delivery date
        correctExecutionTime = schedule.pauseCheckTime;
      }

      // Check if job is running too early (delivery date was rescheduled to future)
      if (correctExecutionTime > now) {
        const delay = correctExecutionTime.getTime() - now.getTime();
        const delayMinutes = Math.round(delay / 1000 / 60);

        console.log(`🔄 [PAYG AUTO-RESCHEDULE] Job running too early for ${reminderType} ${reminderNumber || ''}:`);
        console.log(`   Should run at: ${correctExecutionTime.toISOString()}`);
        console.log(`   Currently: ${now.toISOString()}`);
        console.log(`   Delay: ${delayMinutes} minutes`);

        // Reschedule THIS job
        const queue = this.getQueue(shop);
        const rescheduledJobId = `${shop}-payg-${reminderType === 'pause_check' ? 'pause-check' : `reminder-${reminderNumber}`}-${jobPrefix(purchaseOption)}-${subscriptionCode}-${deliveryIndex}-rescheduled-${Date.now()}`;

        // Track rescheduled job in DB first
        await markJobAsRescheduled(jobId, rescheduledJobId, {
          job_id: rescheduledJobId,
          job_type: reminderType === 'pause_check' ? 'pause_check' : 'payg_email',
          shop: shop,
          subscription_id: subscriptionId,
          subscription_code: subscriptionCode,
          purchase_option: purchaseOption,
          order_index: deliveryIndex,
          delivery_number: deliveryData.deliveryNumber || deliveryIndex,
          delivery_date: deliveryDate,
          scheduled_to_run_at: correctExecutionTime,
          reminder_type: reminderType,
          priority: 2,
          queue_name: `${shop}-queue`,
          job_data: job.data,
        });

        await queue.add(JOB_TYPES.PAY_AS_YOU_GO_EMAIL, job.data, {
          delay,
          jobId: rescheduledJobId,
          priority: 2
        });

        await confirmJobQueued(rescheduledJobId, queue);

        // If this is a reminder, also reschedule all future reminders + pause check
        if (reminderType === 'reminder') {
          console.log(`   🔄 Rescheduling all future jobs (reminders ${reminderNumber + 1}-${totalReminders} + pause check)...`);

          const jobsRescheduled = [];

          // Reschedule future reminders
          for (let i = reminderNumber + 1; i <= totalReminders; i++) {
            const oldJobId = `${shop}-payg-reminder-${i}-${jobPrefix(purchaseOption)}-${subscriptionCode}-${deliveryIndex}`;

            try {
              await this.destroyJob(oldJobId);
              console.log(`      ✅ Destroyed old reminder ${i}: ${oldJobId}`);
            } catch (error) {
              console.log(`      ⚠️ Could not destroy reminder ${i} (may not exist)`);
            }

            // Reschedule with new timing
            const futureReminderTime = schedule.reminderSchedule[i - 1];
            const futureDelay = futureReminderTime.getTime() - Date.now();
            const newReminderJobId = `${shop}-payg-reminder-${i}-${jobPrefix(purchaseOption)}-${subscriptionCode}-${deliveryIndex}-rescheduled-${Date.now()}`;

            const reminderJobData = {
              ...job.data,
              reminderNumber: i,
              totalReminders: totalReminders,
              reminderType: 'reminder'
            };

            await trackJobCreation({
              job_id: newReminderJobId,
              job_type: 'payg_email',
              shop: shop,
              subscription_id: subscriptionId,
              subscription_code: subscriptionCode,
              purchase_option: purchaseOption,
              order_index: deliveryIndex,
              delivery_number: deliveryData.deliveryNumber || deliveryIndex,
              delivery_date: deliveryDate,
              scheduled_to_run_at: futureReminderTime,
              reminder_type: 'reminder',
              priority: 2,
              queue_name: `${shop}-queue`,
              job_data: reminderJobData,
            });

            await queue.add(JOB_TYPES.PAY_AS_YOU_GO_EMAIL, reminderJobData, {
              delay: futureDelay > 0 ? futureDelay : 1000,
              jobId: newReminderJobId,
              priority: 2
            });

            await confirmJobQueued(newReminderJobId, queue);

            jobsRescheduled.push(newReminderJobId);
          }

          // Reschedule pause check
          const oldPauseJobId = `${shop}-payg-pause-check-${jobPrefix(purchaseOption)}-${subscriptionCode}-${deliveryIndex}`;

          try {
            await this.destroyJob(oldPauseJobId);
            console.log(`      ✅ Destroyed old pause check: ${oldPauseJobId}`);
          } catch (error) {
            console.log(`      ⚠️ Could not destroy pause check (may not exist)`);
          }

          const pauseDelay = schedule.pauseCheckTime.getTime() - Date.now();
          const newPauseJobId = `${shop}-payg-pause-check-${jobPrefix(purchaseOption)}-${subscriptionCode}-${deliveryIndex}-rescheduled-${Date.now()}`;

          const pauseJobData = {
            ...job.data,
            reminderType: 'pause_check'
          };

          await trackJobCreation({
            job_id: newPauseJobId,
            job_type: 'pause_check',
            shop: shop,
            subscription_id: subscriptionId,
            subscription_code: subscriptionCode,
            purchase_option: purchaseOption,
            order_index: deliveryIndex,
            delivery_number: deliveryData.deliveryNumber || deliveryIndex,
            delivery_date: deliveryDate,
            scheduled_to_run_at: schedule.pauseCheckTime,
            reminder_type: 'pause_check',
            priority: 2,
            queue_name: `${shop}-queue`,
            job_data: pauseJobData,
          });

          await queue.add(JOB_TYPES.PAY_AS_YOU_GO_EMAIL, pauseJobData, {
            delay: pauseDelay > 0 ? pauseDelay : 1000,
            jobId: newPauseJobId,
            priority: 2
          });

          await confirmJobQueued(newPauseJobId, queue);

          jobsRescheduled.push(newPauseJobId);

          console.log(`   ✅ Rescheduled ${jobsRescheduled.length} future jobs`);
        }

        return {
          success: true,
          subscriptionId,
          subscriptionCode,
          deliveryIndex,
          reminderType,
          reminderNumber,
          totalReminders,
          rescheduled: true,
          originalJobId: jobId,
          newJobId: rescheduledJobId,
          correctExecutionTime: correctExecutionTime.toISOString(),
          processedAt: new Date().toISOString()
        };
      }

      // 4. CHECK IF THIS IS A PAUSE CHECK
      if (reminderType === 'pause_check') {
        const result = await this.handlePaymentReminder(
          job,
          shop,
          admin,
          subscription,
          subscriptionId,
          timelineDetails,
          deliveryIndex,
          deliveryData,
          customerEmail,
          subscriptionCode,
          reminderType,
          purchaseOption,
          detailsTable,
          pauseCheck // Pass the pause check config
        );

        // Mark job as completed
        await markJobAsCompleted(jobId, result);

        return result;
      }

      // 4. CHECK PREVIOUS ORDER COMPLETION (for all reminders)
      if (deliveryIndex > 0) {
        const previousDelivery = timelineDetails[deliveryIndex - 1];

        // Check if previous order is completed (status === 1)
        if (previousDelivery.status !== 1) {

          // Reschedule this job using configurable reminder interval
          const queue = this.getQueue(shop);
          const delayMs = timingConfigToMs(reminderInterval);
          const newJobId = `${shop}-payg-reminder-retry-${jobPrefix(purchaseOption)}-${subscriptionCode}-${deliveryIndex}-${Date.now()}`;
          const scheduledToRunAt = new Date(Date.now() + delayMs);

          await trackJobCreation({
            job_id: newJobId,
            job_type: 'payg_email',
            shop,
            subscription_id: subscriptionId,
            subscription_code: subscriptionCode,
            purchase_option: purchaseOption,
            order_index: deliveryIndex,
            delivery_number: deliveryData.deliveryNumber || deliveryIndex,
            scheduled_to_run_at: scheduledToRunAt,
            job_data: job.data,
            priority: 2,
            queue_name: `${shop}-queue`,
          });

          await queue.add(JOB_TYPES.PAY_AS_YOU_GO_EMAIL, job.data, {
            delay: delayMs,
            jobId: newJobId,
            priority: 2
          });

          await confirmJobQueued(newJobId, queue);

          const result = {
            success: false,
            waiting: true,
            reason: "Previous order not completed",
            deliveryIndex,
            previousDeliveryIndex: deliveryIndex - 1,
            rescheduledFor: scheduledToRunAt.toISOString(),
            newJobId
          };

          // ✅ FIX #2: Mark old job as rescheduled (update status in DB to "rescheduled")
          await db
            .update(scheduledJobsTable)
            .set({
              status: "rescheduled",
              rescheduled_to_job_id: newJobId,
              result: result,
              completed_at: new Date(),
              updated_at: new Date(),
            })
            .where(eq(scheduledJobsTable.job_id, jobId));

          console.log(`✅ [JOB TRACKING] Rescheduled: ${jobId} → ${newJobId}`);

          return result;
        }

      }

      // CHECK: If order is fulfilled (status === 1), skip email
      // NOTE: Don't check reminder_status - edits can be paid while scheduler reminder is still pending
      if (deliveryData.status === 1) {
        const result = {
          success: true,
          orderFulfilled: true,
          reason: "Order already fulfilled",
          deliveryIndex,
          orderName: deliveryData.orderName,
        };

        // ✅ Mark job as completed before returning
        await markJobAsCompleted(jobId, result);

        return result;
      }

      // CHECK: If first_payment already made (by edit or previous scheduler run), skip creating another invoice
      if (deliveryData.first_payment === true) {
        const result = {
          success: true,
          firstPaymentAlreadyCreated: true,
          reason: "First payment invoice already created (via edit or previous scheduler run) - skipping duplicate",
          deliveryIndex,
          reminder_status: deliveryData.reminder_status,
          draft_order_id: deliveryData.draft_order_id,
          invoice_url: deliveryData.invoice_url,
        };

        console.log(`✅ [PAYG SCHEDULER] Skipping - first_payment=true (invoice already created)`);

        // ✅ Mark job as completed before returning
        await markJobAsCompleted(jobId, result);

        return result;
      }

      await job.updateProgress(40);

      // ==========================================
      // Route through the multichannel dispatcher so PAYG reminders can also go
      // to WhatsApp/SMS when enabled. Email remains the system of record for the
      // reminder/pause-check state machine: we gate bookkeeping (and retry) on
      // email success only; WhatsApp/SMS results are additive and logged.
      // No draft order creation - uses pre-generated latest_payment_link.
      // ==========================================

      const eventKey = reminderNumber === 1 ? 'payg_invoice_initial' : 'payg_invoice_reminder';
      const { dispatchNotification } = await import("../notification-dispatcher.server");
      const { resolvePlanName } = await import("../notifications/plan-name.server");
      const dispatch = await dispatchNotification(eventKey, shop, {
        subscriptionId,
        subscriptionType: purchaseOption as 'subscription' | 'bundle',
        customerData: {
          email: customerEmail,
          name: subscription.customer,
          // phone is resolved by the dispatcher from the customer record
        },
        paygData: {
          subscriptionCode,
          deliveryIndex,
          deliveryData,
          reminderNumber,
          totalReminders,
          // Real plan/bundle title for the WhatsApp invoice template's {{3}} (plan_name).
          // Resolver always returns non-empty (Meta rejects empty text params, 131008).
          planName: await resolvePlanName(shop, {
            subscriptionId,
            isBundle: purchaseOption === 'bundle',
            deliveryData,
            code: subscriptionCode,
          }),
        },
      });

      const emailResult = dispatch.channels.email ?? { success: false, error: 'Email channel not attempted' };
      const waResult = dispatch.channels.whatsapp;
      if (waResult || dispatch.channels.sms) {
        console.log(`📣 [PAYG] Additional channels for ${eventKey} #${deliveryIndex + 1}:`,
          { whatsapp: waResult, sms: dispatch.channels.sms });
      }

      // Email is the system of record — but when the customer has no valid email,
      // email is skipped and WhatsApp carries the invoice. Only fail (→ retry) on a
      // genuine email failure with no WhatsApp fallback.
      const deliveredViaWhatsapp = !!emailResult.skipped && !!waResult?.success;
      if (!emailResult.success && !deliveredViaWhatsapp) {
        throw new Error(`Reminder send failed: email=${emailResult.error} whatsapp=${waResult?.error ?? 'n/a'}`);
      }
      const sentMessageId = emailResult.success ? emailResult.messageId : waResult?.messageId;

      await job.updateProgress(90);

      // Update timeline with reminder sent info
      const timestamp = new Date().toISOString();
      const isFirstReminder = reminderNumber === 1;

      deliveryData.reminder_status = "invoice_sent";
      deliveryData[`reminder_${reminderNumber}_sent_at`] = timestamp;
      deliveryData.last_updated = timestamp;

      if (isFirstReminder) {
        deliveryData.invoice_sent_at = timestamp;
        // Note: first_payment is set by completePaygPayment when customer actually pays
      }

      timelineDetails[deliveryIndex] = deliveryData;

      await db
        .update(detailsTable)
        .set({ details: JSON.stringify(timelineDetails) })
        .where(eq(detailsTable.id, subscriptionId));

      await job.updateProgress(100);

      // Mark job as completed
      await markJobAsCompleted(jobId, {
        emailSent: true,
        reminderNumber,
        totalReminders,
        paymentLink: deliveryData.latest_payment_link,
        emailMessageId: sentMessageId,
        processedAt: timestamp,
      });

      return {
        success: true,
        shop,
        subscriptionId,
        subscriptionCode,
        deliveryIndex,
        reminderNumber,
        totalReminders,
        emailSent: true,
        paymentLink: deliveryData.latest_payment_link,
        emailMessageId: sentMessageId,
        processedAt: timestamp,
      };

    } catch (error: any) {
      console.error(`❌ [${shop}] Error sending pay-as-you-go email:`, error);
      await job.updateProgress(100);

      // Mark job as failed in database
      await markJobAsFailed(jobId, error, job.attemptsMade + 1);

      throw error;
    }
  }

  // ==========================================
  // PUBLIC METHODS FOR JOB MANAGEMENT
  // ==========================================

  // DESTROY SPECIFIC JOB BY ID
  async destroyJob(jobId: string) {
    
    try {
      // Try to find the job across all active queues
      for (const [queueName, queue] of this.queues) {
        try {
          // Get job by ID from this queue
          const job = await queue.getJob(jobId);
          
          if (job) {
            
            // Remove the job
            await job.remove();
            
            return {
              success: true,
              jobId,
              queueName,
              message: 'Job successfully destroyed'
            };
          }
        } catch (queueError: any) {
          // Continue checking other queues if job not found in this one
        }
      }
      
      // If we get here, job wasn't found in any active queue
      console.warn(`⚠️ Job ${jobId} not found in any active queue`);
      
      return {
        success: false,
        jobId,
        error: 'Job not found in any active queue',
        message: 'Job may have already completed, failed, or been removed'
      };
      
    } catch (error: any) {
      console.error(`❌ Error destroying job ${jobId}:`, error);
      return {
        success: false,
        jobId,
        error: error.message
      };
    }
  }

  // DESTROY MULTIPLE JOBS BY IDS
  async destroyJobs(jobIds: string[]) {
    
    const results = {
      destroyed: 0,
      failed: 0,
      details: [] as any[]
    };
    
    for (const jobId of jobIds) {
      const result = await this.destroyJob(jobId);
      
      if (result.success) {
        results.destroyed++;
      } else {
        results.failed++;
      }
      
      results.details.push(result);
    }
    
    return results;
  }

  async addWebhookProcessingJob(shop: string, webhookData: {
    orderId: string;
    customerId?: string;
    customerEmail: string;
    orderName?: string;
    totalPrice?: string;
  }) {
    const queue = this.getQueue(shop);
    
    
    const job = await queue.add(JOB_TYPES.PROCESS_WEBHOOK, {
      shop,
      ...webhookData,
      webhookReceivedAt: new Date().toISOString()
    }, {
      priority: 1,
    });
    
    return job;
  }

  async scheduleDeliveryJobs(shop: string, subscriptionData: {
    subscriptionId: number;
    subscriptionCode: string;
    customerEmail: string;
    timelineDetails: Array<any>;
    purchase_option: 'subscription' | 'bundle';
  }) {
    const queue = this.getQueue(shop);


    // Fetch settings for time_to_delivery configuration
    const [settings] = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    const timingConfigs = settings?.timing_configs as any;
    const timeToDelivery = timingConfigs?.time_to_delivery || { measure: 7, unit: 'days' };

    const scheduledJobs = [];
    const now = new Date();

    // ===== SMART SCHEDULING LOGIC =====

    // Step 1: Filter and categorize orders
    const pendingOrders = [];
    const overdueOrders = [];
    const futureOrders = [];
    let paymentPendingFound = false;

    // ✅ NEW: Start from index 1 to skip timeline[0] (null placeholder for 1-indexed array)
    for (let index = 1; index < subscriptionData.timelineDetails.length; index++) {
      const delivery = subscriptionData.timelineDetails[index];

      // Skip null entries (timeline[0] is null placeholder)
      if (!delivery) {
        continue;
      }

      const deliveryDate = new Date(delivery.datetime);
      const isOverdue = deliveryDate.getTime() < now.getTime();
      
      // Check order status
      const status = delivery.status || 0; // Default to pending if not set
      const isCompleted = status === 1;
      const isPending = status === 0;

      // ✅ CRITICAL: Skip PAYG deliveries - they get delivery jobs ONLY after payment (in draft order webhook)
      const isPayAsYouGo = delivery.payment_method === "pay_as_you_go";
      if (isPayAsYouGo) {
        console.log(`   ⏭️ Skipping PAYG delivery #${index} - delivery jobs scheduled after payment only`);
        continue;
      }

      // Check for payment pending scenarios
      const isPaymentPending = delivery.paymentPending || delivery.swapPending || delivery.editPending || false;

      if (isCompleted) {
        continue;
      }

      if (!isPending) {
        continue;
      }
      
      // Track payment pending status
      if (isPaymentPending) {
        paymentPendingFound = true;
      }
      
      // Categorize pending orders
      if (isPending) {
        pendingOrders.push({ delivery, index, deliveryDate, isOverdue, isPaymentPending });
        
        if (isOverdue && !isPaymentPending) {
          overdueOrders.push({ delivery, index, deliveryDate, isPaymentPending });
        } else if (!isOverdue && !isPaymentPending) {
          futureOrders.push({ delivery, index, deliveryDate, isPaymentPending });
        }
      }
    }
    
    
    // Step 2: Schedule overdue orders with staggered delays to prevent rate limiting
    if (overdueOrders.length > 0) {
      
      for (let i = 0; i < overdueOrders.length; i++) {
        const order = overdueOrders[i];
        const daysPastDue = Math.floor((now.getTime() - order.deliveryDate.getTime()) / (1000 * 60 * 60 * 24));
        
        // Stagger delays: 1s, 6s, 11s, 16s, 21s, etc. (5-second intervals)
        const staggerDelay = 1000 + (i * 5000); // Base 1s + 5s per order
        

        const jobId = `${shop}-delivery-${jobPrefix(subscriptionData.purchase_option)}-${subscriptionData.subscriptionCode}-${order.index}`;
        const jobExecutionTime = new Date(Date.now() + staggerDelay);

        const jobData = {
          shop,
          subscriptionId: subscriptionData.subscriptionId,
          subscriptionCode: subscriptionData.subscriptionCode,
          customerEmail: subscriptionData.customerEmail,
          orderIndex: order.index,
          scheduledFor: order.delivery.datetime,
          purchase_option: subscriptionData.purchase_option,
          isOverdue: true,
          daysPastDue: daysPastDue,
          staggerIndex: i,
        };

        // 1. Track in DB first
        await trackJobCreation({
          job_id: jobId,
          job_type: 'delivery',
          shop: shop,
          subscription_id: subscriptionData.subscriptionId,
          subscription_code: subscriptionData.subscriptionCode,
          purchase_option: subscriptionData.purchase_option,
          order_index: order.index,
          delivery_number: order.delivery.deliveryNumber || order.index,
          delivery_date: order.deliveryDate,
          scheduled_to_run_at: jobExecutionTime,
          job_data: jobData,
          priority: 1,
          queue_name: `${shop}-queue`,
        });

        // 2. Add to Redis
        const job = await queue.add(JOB_TYPES.SCHEDULED_DELIVERY, jobData, {
          delay: staggerDelay,
          priority: 1,
          jobId: jobId,
        });

        // 3. Verify in Redis and confirm in DB
        await confirmJobQueued(jobId, queue);

        scheduledJobs.push({
          jobId: job.id,
          orderIndex: order.index,
          scheduledFor: order.delivery.datetime,
          delay: staggerDelay,
          shop: shop,
          isOverdue: true,
          daysPastDue: daysPastDue,
          staggerIndex: i
        });
      }
    }
    
    // Step 3: Schedule future orders normally (unless payment pending blocks them)
    if (futureOrders.length > 0) {
      
      // Check if payment pending should block future orders
      if (paymentPendingFound) {
        
        // Only schedule orders that are NOT blocked by payment pending
        for (const order of futureOrders) {
          // Find if there's any earlier payment pending order
          const hasEarlierPaymentPending = pendingOrders.some(po => 
            po.isPaymentPending && po.index < order.index
          );
          
          if (hasEarlierPaymentPending) {
            continue;
          }

          // Schedule normally if not blocked
          // Calculate job execution time by subtracting time_to_delivery from delivery date
          const jobExecutionTime = new Date(order.deliveryDate);
          switch (timeToDelivery.unit) {
            case 'mins':
            case 'minutes':
              jobExecutionTime.setMinutes(jobExecutionTime.getMinutes() - timeToDelivery.measure);
              break;
            case 'days':
              jobExecutionTime.setDate(jobExecutionTime.getDate() - timeToDelivery.measure);
              break;
            case 'weeks':
              jobExecutionTime.setDate(jobExecutionTime.getDate() - (timeToDelivery.measure * 7));
              break;
            case 'months':
              jobExecutionTime.setMonth(jobExecutionTime.getMonth() - timeToDelivery.measure);
              break;
          }
          const delay = jobExecutionTime.getTime() - now.getTime();


          const jobId = `${shop}-delivery-${jobPrefix(subscriptionData.purchase_option)}-${subscriptionData.subscriptionCode}-${order.index}`;

          const jobData = {
            shop,
            subscriptionId: subscriptionData.subscriptionId,
            subscriptionCode: subscriptionData.subscriptionCode,
            customerEmail: subscriptionData.customerEmail,
            orderIndex: order.index,
            scheduledFor: jobExecutionTime.toISOString(),
            purchase_option: subscriptionData.purchase_option,
          };

          await trackJobCreation({
            job_id: jobId,
            job_type: 'delivery',
            shop: shop,
            subscription_id: subscriptionData.subscriptionId,
            subscription_code: subscriptionData.subscriptionCode,
            purchase_option: subscriptionData.purchase_option,
            order_index: order.index,
            delivery_number: order.delivery.deliveryNumber || order.index,
            delivery_date: order.deliveryDate,
            scheduled_to_run_at: jobExecutionTime,
            job_data: jobData,
            priority: 2,
            queue_name: `${shop}-queue`,
          });

          const job = await queue.add(JOB_TYPES.SCHEDULED_DELIVERY, jobData, {
            delay: delay,
            priority: 2,
            jobId: jobId,
          });

          await confirmJobQueued(jobId, queue);

          scheduledJobs.push({
            jobId: job.id,
            orderIndex: order.index,
            scheduledFor: order.delivery.datetime,
            delay: delay,
            shop: shop
          });
        }
      } else {
        // No payment pending - schedule all future orders normally
        for (const order of futureOrders) {
          // Calculate job execution time by subtracting time_to_delivery from delivery date
          const jobExecutionTime = new Date(order.deliveryDate);
          switch (timeToDelivery.unit) {
            case 'mins':
            case 'minutes':
              jobExecutionTime.setMinutes(jobExecutionTime.getMinutes() - timeToDelivery.measure);
              break;
            case 'days':
              jobExecutionTime.setDate(jobExecutionTime.getDate() - timeToDelivery.measure);
              break;
            case 'weeks':
              jobExecutionTime.setDate(jobExecutionTime.getDate() - (timeToDelivery.measure * 7));
              break;
            case 'months':
              jobExecutionTime.setMonth(jobExecutionTime.getMonth() - timeToDelivery.measure);
              break;
          }
          const delay = jobExecutionTime.getTime() - now.getTime();


          const jobId = `${shop}-delivery-${jobPrefix(subscriptionData.purchase_option)}-${subscriptionData.subscriptionCode}-${order.index}`;

          const jobData = {
            shop,
            subscriptionId: subscriptionData.subscriptionId,
            subscriptionCode: subscriptionData.subscriptionCode,
            customerEmail: subscriptionData.customerEmail,
            orderIndex: order.index,
            scheduledFor: jobExecutionTime.toISOString(),
            purchase_option: subscriptionData.purchase_option,
          };

          await trackJobCreation({
            job_id: jobId,
            job_type: 'delivery',
            shop: shop,
            subscription_id: subscriptionData.subscriptionId,
            subscription_code: subscriptionData.subscriptionCode,
            purchase_option: subscriptionData.purchase_option,
            order_index: order.index,
            delivery_number: order.delivery.deliveryNumber || order.index,
            delivery_date: order.deliveryDate,
            scheduled_to_run_at: jobExecutionTime,
            job_data: jobData,
            priority: 2,
            queue_name: `${shop}-queue`,
          });

          const job = await queue.add(JOB_TYPES.SCHEDULED_DELIVERY, jobData, {
            delay: delay,
            priority: 2,
            jobId: jobId,
          });

          await confirmJobQueued(jobId, queue);

          scheduledJobs.push({
            jobId: job.id,
            orderIndex: order.index,
            scheduledFor: order.delivery.datetime,
            delay: delay,
            shop: shop
          });
        }
      }
    }
    

    return scheduledJobs;
  }

  async schedulePayAsYouGoEmailJobs(shop: string, subscriptionData: {
    subscriptionId: number;
    subscriptionCode: string;
    customerEmail: string;
    timelineDetails: Array<any>;
    purchase_option: 'subscription' | 'bundle';
  }) {
    const queue = this.getQueue(shop);


    // Fetch settings for time_to_delivery and payg_reminder configuration
    const [settings] = await db
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.shop, shop))
      .limit(1);

    const timingConfigs = settings?.timing_configs as any;
    const timeToDelivery = timingConfigs?.time_to_delivery || { measure: 7, unit: 'days' };
    const paygReminder = timingConfigs?.payg_reminder || { measure: 1, unit: 'days' };
    const reminderGap = timingConfigs?.reminder_gap || timingConfigs?.reminder_interval || { measure: 24, unit: 'hours' };

    const scheduledJobs = [];
    const now = new Date();

    for (let index = 0; index < subscriptionData.timelineDetails.length; index++) {
      const delivery = subscriptionData.timelineDetails[index];

      // Skip null entries (timeline[0] is null for 1-indexed arrays)
      if (!delivery) {
        continue;
      }

      // Only schedule for pay-as-you-go deliveries
      if (delivery.payment_method !== "pay_as_you_go") {
        continue;
      }

      // Skip completed deliveries
      if (delivery.status === 1) {
        continue;
      }

      // Skip if invoice has been paid
      if (delivery.first_payment === true) {
        console.log(`   ⏭️ Skipping delivery #${index + 1} - invoice already paid`);
        continue;
      }

      const deliveryDate = new Date(delivery.datetime);

      // ✅ NEW: Calculate dynamic reminder schedule
      const schedule = this.calculateReminderSchedule(
        deliveryDate,
        timeToDelivery,
        paygReminder,
        reminderGap
      );

      console.log(`📧 [PAYG] Scheduling ${schedule.numberOfReminders} reminders + pause check for delivery #${index + 1}`);

      // ✅ NEW: Schedule all reminder jobs upfront
      for (let reminderNum = 1; reminderNum <= schedule.numberOfReminders; reminderNum++) {
        const reminderTime = schedule.reminderSchedule[reminderNum - 1];
        const delay = reminderTime.getTime() - now.getTime();
        const reminderDelay = delay > 0 ? delay : 1000; // Minimum 1 second delay

        const jobId = `${shop}-payg-reminder-${reminderNum}-${jobPrefix(subscriptionData.purchase_option)}-${subscriptionData.subscriptionCode}-${index}`;

        const reminderJobData = {
          shop,
          subscriptionId: subscriptionData.subscriptionId,
          subscriptionCode: subscriptionData.subscriptionCode,
          customerEmail: subscriptionData.customerEmail,
          deliveryIndex: index,
          deliveryDate: delivery.datetime,
          purchase_option: subscriptionData.purchase_option,
          productTitle: delivery.productTitle,
          variantId: delivery.variantId,
          productId: delivery.productId,
          price: delivery.price,
          freebieIds: delivery.freebieIds || [],
          additionalProducts: delivery.additionalProducts || [],
          bundle_products: delivery.bundle_products || [],
          reminderNumber: reminderNum,
          totalReminders: schedule.numberOfReminders,
          reminderType: 'reminder'
        };

        await trackJobCreation({
          job_id: jobId,
          job_type: 'payg_email',
          shop: shop,
          subscription_id: subscriptionData.subscriptionId,
          subscription_code: subscriptionData.subscriptionCode,
          purchase_option: subscriptionData.purchase_option,
          order_index: index,
          delivery_number: delivery.deliveryNumber || index,
          delivery_date: deliveryDate,
          scheduled_to_run_at: reminderTime,
          reminder_type: 'reminder',
          priority: 2,
          queue_name: `${shop}-queue`,
          job_data: reminderJobData,
        });

        const job = await queue.add(JOB_TYPES.PAY_AS_YOU_GO_EMAIL, reminderJobData, {
          delay: reminderDelay,
          priority: 2,
          jobId: jobId,
        });

        await confirmJobQueued(jobId, queue);

        // Admin notification for first reminder only
        if (reminderNum === 1) {
          try {
            const { createAdminNotification } = await import("../admin-notifications.server");
            await createAdminNotification(shop, 'payg_invoice_created', {
              delivery_number: delivery.deliveryNumber || index,
              amount: delivery.totalAmount || delivery.price || 0,
              currency: delivery.currency || 'USD',
              customer_name: subscriptionData.customerEmail || '',
              subscription_id: subscriptionData.subscriptionId,
            });
          } catch (_) {}
        }

        scheduledJobs.push({
          jobId: job.id,
          deliveryIndex: index,
          reminderNumber: reminderNum,
          scheduledFor: reminderTime.toISOString(),
          delay: reminderDelay,
          shop: shop
        });
      }

      // ✅ NEW: Schedule pause check on delivery date
      const pauseDelay = schedule.pauseCheckTime.getTime() - now.getTime();
      const pauseCheckDelay = pauseDelay > 0 ? pauseDelay : 1000;

      const pauseJobId = `${shop}-payg-pause-check-${jobPrefix(subscriptionData.purchase_option)}-${subscriptionData.subscriptionCode}-${index}`;

      const pauseCheckJobData = {
        shop,
        subscriptionId: subscriptionData.subscriptionId,
        subscriptionCode: subscriptionData.subscriptionCode,
        customerEmail: subscriptionData.customerEmail,
        deliveryIndex: index,
        deliveryDate: delivery.datetime,
        purchase_option: subscriptionData.purchase_option,
        productTitle: delivery.productTitle,
        variantId: delivery.variantId,
        productId: delivery.productId,
        price: delivery.price,
        freebieIds: delivery.freebieIds || [],
        additionalProducts: delivery.additionalProducts || [],
        bundle_products: delivery.bundle_products || [],
        reminderType: 'pause_check'
      };

      await trackJobCreation({
        job_id: pauseJobId,
        job_type: 'pause_check',
        shop: shop,
        subscription_id: subscriptionData.subscriptionId,
        subscription_code: subscriptionData.subscriptionCode,
        purchase_option: subscriptionData.purchase_option,
        order_index: index,
        delivery_number: delivery.deliveryNumber || index,
        delivery_date: deliveryDate,
        scheduled_to_run_at: schedule.pauseCheckTime,
        reminder_type: 'pause_check',
        priority: 2,
        queue_name: `${shop}-queue`,
        job_data: pauseCheckJobData,
      });

      const pauseJob = await queue.add(JOB_TYPES.PAY_AS_YOU_GO_EMAIL, pauseCheckJobData, {
        delay: pauseCheckDelay,
        priority: 2,
        jobId: pauseJobId,
      });

      await confirmJobQueued(pauseJobId, queue);

      scheduledJobs.push({
        jobId: pauseJob.id,
        deliveryIndex: index,
        reminderType: 'pause_check',
        scheduledFor: schedule.pauseCheckTime.toISOString(),
        delay: pauseCheckDelay,
        shop: shop
      });
    }


    return scheduledJobs;
  }

  // ==========================================
  // SCHEDULE SINGLE DELIVERY JOB (PAYG)
  // ==========================================
  async scheduleSingleDeliveryJob(shop: string, deliveryData: {
    subscriptionId: number;
    subscriptionCode: string;
    customerEmail: string;
    orderIndex: number;
    deliveryDate: string;
    purchase_option: 'subscription' | 'bundle';
  }, delay: number) {
    const queue = this.getQueue(shop);


    const jobExecutionTime = new Date(Date.now() + delay);


    const jobId = `${shop}-delivery-${jobPrefix(deliveryData.purchase_option)}-${deliveryData.subscriptionCode}-${deliveryData.orderIndex}`;

    const jobData = {
      shop: shop,
      subscriptionId: deliveryData.subscriptionId,
      subscriptionCode: deliveryData.subscriptionCode,
      customerEmail: deliveryData.customerEmail,
      orderIndex: deliveryData.orderIndex,
      scheduledFor: jobExecutionTime.toISOString(),
      purchase_option: deliveryData.purchase_option,
    };

    await trackJobCreation({
      job_id: jobId,
      job_type: 'delivery',
      shop: shop,
      subscription_id: deliveryData.subscriptionId,
      subscription_code: deliveryData.subscriptionCode,
      purchase_option: deliveryData.purchase_option,
      order_index: deliveryData.orderIndex,
      delivery_number: deliveryData.orderIndex,
      delivery_date: new Date(deliveryData.deliveryDate),
      scheduled_to_run_at: jobExecutionTime,
      job_data: jobData,
      priority: 1,
      queue_name: `${shop}-queue`,
    });

    const job = await queue.add(JOB_TYPES.SCHEDULED_DELIVERY, jobData, {
      delay: delay,
      priority: 1,
      jobId: jobId,
    });

    await confirmJobQueued(jobId, queue);

    return {
      jobId: job.id,
      orderIndex: deliveryData.orderIndex,
      scheduledFor: deliveryData.deliveryDate,
      delay: delay,
      shop: shop
    };
  }

  // ==========================================
  // QUEUE STATS FOR SPECIFIC SHOP
  // ==========================================

  async getShopQueueStats(shop: string) {
    const queue = this.getQueue(shop);
    
    const waiting = await queue.getWaiting();
    const active = await queue.getActive();
    const completed = await queue.getCompleted();
    const failed = await queue.getFailed();
    const delayed = await queue.getDelayed();
    
    return {
      shop,
      queueName: this.getQueueName(shop),
      waiting: waiting.length,
      active: active.length,
      completed: completed.length,
      failed: failed.length,
      delayed: delayed.length,
      totalJobs: waiting.length + active.length + completed.length + failed.length + delayed.length
    };
  }

  // ==========================================
  // GET ALL SHOPS WITH QUEUES
  // ==========================================

  getAllShopQueues() {
    return Array.from(this.queues.keys()).map(queueName => {
      const shop = this.extractShopFromQueueName(queueName);
      return {
        shop,
        queueName,
        hasWorker: this.workers.has(queueName),
        hasEvents: this.queueEvents.has(queueName)
      };
    });
  }

  // HELPER: EXTRACT SHOP NAME FROM QUEUE NAME
  private extractShopFromQueueName(queueName: string): string {
    return queueName
      .replace('subscription-', '')
      .replace(/_/g, '.')
      .toLowerCase();
  }

  // ==========================================
  // CLEANUP FOR SPECIFIC SHOP (LEGACY)
  // ==========================================

  async cleanupShopQueue(shop: string) {
    const queue = this.getQueue(shop);
    
    
    const statsBefore = await this.getShopQueueStats(shop);
    
    await queue.clean(0, 10000, 'completed');
    await queue.clean(0, 10000, 'failed');
    await queue.clean(0, 10000, 'active');
    await queue.clean(0, 10000, 'waiting');
    
    const delayedJobs = await queue.getDelayed();
    for (const job of delayedJobs) {
      await job.remove();
    }
    
    
    return {
      success: true,
      shop,
      jobsRemoved: statsBefore.totalJobs
    };
  }

  // ==========================================
  // GRACEFUL SHUTDOWN
  // ==========================================

  async gracefulShutdown() {
    
    const shutdownPromises = [];
    
    for (const [queueName, worker] of this.workers) {
      shutdownPromises.push(worker.close());
    }
    
    for (const [queueName, queue] of this.queues) {
      shutdownPromises.push(queue.close());
    }
    
    for (const [queueName, queueEvents] of this.queueEvents) {
      shutdownPromises.push(queueEvents.close());
    }
    
    await Promise.all(shutdownPromises);
    
  }
}

// ==========================================
// EXPORT SINGLETON INSTANCE & HELPER FUNCTIONS
// ==========================================

const shopQueueManager = ShopQueueManager.getInstance();

// Export convenience functions that use shop parameter
export async function addWebhookProcessingJob(shop: string, webhookData: any) {
  return await shopQueueManager.addWebhookProcessingJob(shop, webhookData);
}

export async function scheduleDeliveryJobs(shop: string, subscriptionData: any) {
  return await shopQueueManager.scheduleDeliveryJobs(shop, subscriptionData);
}

export async function schedulePayAsYouGoEmailJobs(shop: string, subscriptionData: any) {
  return await shopQueueManager.schedulePayAsYouGoEmailJobs(shop, subscriptionData);
}

export async function scheduleSingleDeliveryJob(shop: string, deliveryData: any, delay: number) {
  return await shopQueueManager.scheduleSingleDeliveryJob(shop, deliveryData, delay);
}

export async function getShopQueueStats(shop: string) {
  return await shopQueueManager.getShopQueueStats(shop);
}

export async function getAllShopQueues() {
  return shopQueueManager.getAllShopQueues();
}

export async function cleanupShopQueue(shop: string) {
  return await shopQueueManager.cleanupShopQueue(shop);
}


export async function destroyJob(jobId: string) {
  return await shopQueueManager.destroyJob(jobId);
}

export async function destroyJobs(jobIds: string[]) {
  return await shopQueueManager.destroyJobs(jobIds);
}

// Start job recovery reconciliation loop (every 1 hour)
import { startReconciliationLoop, stopReconciliationLoop } from './job-recovery';
startReconciliationLoop(60 * 60 * 1000);

// Setup graceful shutdown
process.on('SIGINT', () => { stopReconciliationLoop(); shopQueueManager.gracefulShutdown(); });
process.on('SIGTERM', () => { stopReconciliationLoop(); shopQueueManager.gracefulShutdown(); });


export { shopQueueManager, JOB_TYPES };