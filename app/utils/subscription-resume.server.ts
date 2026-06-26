/**
 * Shared utility functions for subscription resume operations
 * Used by both manual resume (admin UI) and auto-resume (payment webhook)
 */

import { db } from "../db.server";
import { subscribePlanOptionTable, bundlePlanOptionTable } from "../../drizzle/schema";
import { eq, and } from "drizzle-orm";
import { recalculateFutureDates } from "../models/Subscribe.server";
import { scheduleDeliveryJobs, schedulePayAsYouGoEmailJobs } from "../services/queue/shop-queue-manager";

export interface SubscriptionFrequency {
  value: number;
  unit: string;
}

/**
 * Get frequency from plan option table
 * Used when frequency is not available from form data (e.g., auto-resume)
 */
export async function getPlanOptionFrequency(
  planOptionCode: number | null,
  parentId: number,
  isBundle: boolean
): Promise<SubscriptionFrequency | null> {
  if (!planOptionCode) return null;

  try {
    if (isBundle) {
      const [planOption] = await db
        .select()
        .from(bundlePlanOptionTable)
        .where(and(
          eq(bundlePlanOptionTable.optionCode, planOptionCode),
          eq(bundlePlanOptionTable.bundleId, parentId)
        ))
        .limit(1);
      return planOption?.planFreq as SubscriptionFrequency || null;
    } else {
      const [planOption] = await db
        .select()
        .from(subscribePlanOptionTable)
        .where(and(
          eq(subscribePlanOptionTable.optionCode, planOptionCode),
          eq(subscribePlanOptionTable.subscribeId, parentId)
        ))
        .limit(1);
      return planOption?.planFreq as SubscriptionFrequency || null;
    }
  } catch (e) {
    console.error(`❌ [getPlanOptionFrequency] Failed:`, e);
    return null;
  }
}

/**
 * Reschedule pending delivery dates in timeline
 * @param timelineDetails - The timeline array
 * @param frequency - { value, unit }
 * @param resumeDate - Start date for rescheduling
 * @param options - Optional: startAfterIndex to only reschedule deliveries after a certain index
 */
export function rescheduleTimelineDates(
  timelineDetails: any[],
  frequency: SubscriptionFrequency,
  resumeDate: Date,
  options?: { startAfterIndex?: number; startAtIndex?: number }
): { updatedTimeline: any[]; rescheduledCount: number } {
  // startAtIndex is inclusive (includes that index), startAfterIndex is exclusive
  const startAfterIndex = options?.startAtIndex !== undefined
    ? options.startAtIndex - 1
    : (options?.startAfterIndex ?? -1); // -1 means reschedule all pending

  // Count pending deliveries that need rescheduling
  const pendingDeliveries = timelineDetails.filter(
    (d: any, idx: number) => d && d.status === 0 && idx > startAfterIndex
  );
  const pendingCount = pendingDeliveries.length;

  if (pendingCount === 0) {
    return { updatedTimeline: timelineDetails, rescheduledCount: 0 };
  }

  // Calculate new dates
  const newDates = recalculateFutureDates(
    frequency.value,
    frequency.unit,
    pendingCount,
    resumeDate
  );

  // Update timeline
  let pendingIndex = 0;
  const updatedTimeline = timelineDetails.map((delivery: any, idx: number) => {
    if (!delivery) return delivery;

    if (delivery.status === 0 && idx > startAfterIndex) {
      const newDate = newDates[pendingIndex];
      console.log(`  📦 Delivery #${delivery.deliveryNumber}: ${delivery.datetime} -> ${newDate}`);
      pendingIndex++;
      return { ...delivery, datetime: newDate };
    }

    return delivery;
  });

  console.log(`✅ Rescheduled ${pendingIndex} delivery dates`);
  return { updatedTimeline, rescheduledCount: pendingIndex };
}

/**
 * Schedule all necessary jobs after resume
 */
export async function scheduleResumeJobs(
  shop: string,
  params: {
    subscriptionId: number;
    subscriptionCode: string;
    customerEmail: string;
    timelineDetails: any[];
    purchaseOption: 'subscription' | 'bundle';
  }
): Promise<{ deliveryJobsCount: number; emailJobsCount: number }> {
  let deliveryJobsCount = 0;
  let emailJobsCount = 0;

  try {
    // 1. Schedule delivery jobs
    const deliveryJobs = await scheduleDeliveryJobs(shop, {
      subscriptionId: params.subscriptionId,
      subscriptionCode: params.subscriptionCode,
      customerEmail: params.customerEmail,
      timelineDetails: params.timelineDetails,
      purchase_option: params.purchaseOption,
    });
    deliveryJobsCount = deliveryJobs.length;
    console.log(`✅ Scheduled ${deliveryJobsCount} delivery jobs`);

    // 2. Schedule PAYG email jobs if needed
    const hasPayAsYouGo = params.timelineDetails.some(
      (order: any) => order && order.payment_method === "pay_as_you_go"
    );

    if (hasPayAsYouGo) {
      const emailJobs = await schedulePayAsYouGoEmailJobs(shop, {
        subscriptionId: params.subscriptionId,
        subscriptionCode: params.subscriptionCode,
        customerEmail: params.customerEmail,
        timelineDetails: params.timelineDetails,
        purchase_option: params.purchaseOption,
      });
      emailJobsCount = emailJobs.length;
      console.log(`✅ Scheduled ${emailJobsCount} PAYG email jobs`);
    }
  } catch (error) {
    console.error(`⚠️ Error scheduling resume jobs:`, error);
  }

  return { deliveryJobsCount, emailJobsCount };
}

/**
 * Reschedule a single delivery or shift all future deliveries
 * Used by admin timeline and customer portal
 * @param timelineDetails - The timeline array
 * @param targetIndex - Index of delivery to reschedule
 * @param newDateTime - New date/time for the delivery
 * @param mode - "current" (single) or "shift_all" (shift all future by delta)
 */
export function rescheduleDeliveryInTimeline(
  timelineDetails: any[],
  targetIndex: number,
  newDateTime: Date,
  mode: "current" | "shift_all" = "current"
): { updatedTimeline: any[]; affectedCount: number } {
  const targetEntry = timelineDetails[targetIndex];
  if (!targetEntry) {
    return { updatedTimeline: timelineDetails, affectedCount: 0 };
  }

  const originalDate = new Date(targetEntry.datetime);
  const timeDelta = newDateTime.getTime() - originalDate.getTime();

  // Update target delivery
  const updatedTimeline = [...timelineDetails];
  updatedTimeline[targetIndex] = {
    ...targetEntry,
    datetime: newDateTime.toISOString(),
  };

  let affectedCount = 1;

  // If shift_all, update all future pending deliveries
  if (mode === "shift_all") {
    console.log(`🔄 [RESCHEDULE] Shifting all future deliveries by ${Math.round(timeDelta / 1000 / 60 / 60 / 24)} days`);

    for (let i = targetIndex + 1; i < updatedTimeline.length; i++) {
      const futureDelivery = updatedTimeline[i];
      if (!futureDelivery) continue;
      if (futureDelivery.status === 1) continue; // Skip completed

      const oldDate = new Date(futureDelivery.datetime);
      const newDate = new Date(oldDate.getTime() + timeDelta);

      updatedTimeline[i] = {
        ...futureDelivery,
        datetime: newDate.toISOString(),
      };
      affectedCount++;

      console.log(`  📦 Shifted delivery #${futureDelivery.deliveryNumber}: ${oldDate.toISOString()} -> ${newDate.toISOString()}`);
    }
  }

  console.log(`✅ [RESCHEDULE] ${affectedCount} delivery(s) rescheduled (mode: ${mode})`);
  return { updatedTimeline, affectedCount };
}
