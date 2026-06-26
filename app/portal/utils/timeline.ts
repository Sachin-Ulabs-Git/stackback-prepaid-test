export function parseTimeline(details: string | null) {
  let nextDelivery: any = null;
  let paymentMethod: string | null = null;
  let products: any[] = [];
  let currency = "USD";
  let paymentLink: string | null = null;
  let paymentAmount: number | null = null;
  let hasCompletedEntries = false;
  let nextDeliveryIndex: number | null = null;

  if (!details) return { nextDelivery, paymentMethod, products, currency, paymentLink, paymentAmount, hasCompletedEntries, nextDeliveryIndex };

  try {
    const timeline = JSON.parse(details);
    if (!Array.isArray(timeline)) return { nextDelivery, paymentMethod, products, currency, paymentLink, paymentAmount, hasCompletedEntries, nextDeliveryIndex };

    const entries = timeline.filter((d: any) => d !== null);
    hasCompletedEntries = entries.some((d: any) => d.status === 1);

    // Find the first pending delivery with its original timeline array index
    let earliestPendingTime = Infinity;
    for (let i = 0; i < timeline.length; i++) {
      const d = timeline[i];
      if (!d || d.status !== 0) continue;
      const t = new Date(d.datetime).getTime();
      if (t < earliestPendingTime) {
        earliestPendingTime = t;
        nextDelivery = d;
        nextDeliveryIndex = i;
      }
    }

    if (nextDelivery) {
      paymentMethod = nextDelivery.payment_method;
      currency = nextDelivery.currency || "USD";
      products = nextDelivery.products || [];
      paymentLink = nextDelivery.latest_payment_link || null;

      // Amount: pending edit's total_charge takes priority, else delivery totalAmount
      const pendingUpdate = (nextDelivery.updates || [])
        .find((u: any) => u.payment_status === "pending" && u.total_charge > 0);
      paymentAmount = pendingUpdate
        ? pendingUpdate.total_charge
        : (nextDelivery.totalAmount || null);
    } else {
      const completed = entries
        .filter((d: any) => d.status === 1)
        .sort((a: any, b: any) => new Date(b.datetime).getTime() - new Date(a.datetime).getTime());
      if (completed.length > 0) {
        paymentMethod = completed[0].payment_method;
        currency = completed[0].currency || "USD";
        products = completed[0].products || [];
      }
    }
  } catch {}

  return { nextDelivery, paymentMethod, products, currency, paymentLink, paymentAmount, hasCompletedEntries, nextDeliveryIndex };
}

export function buildStatuses(status: string | null, nextDelivery: any, paymentMethod: string | null, hasCompletedEntries: boolean = false): string[] {
  const statuses: string[] = [];
  const s = status || "active";

  // Infer complete state: all deliveries fulfilled, not cancelled
  if (!nextDelivery && hasCompletedEntries && s !== "cancelled") {
    statuses.push("complete");
  } else if (["active", "paused", "cancelled", "complete"].includes(s)) {
    statuses.push(s);
  }

  // PAYG unpaid delivery
  if (paymentMethod === "pay_as_you_go" && nextDelivery?.first_payment === false && nextDelivery?.status === 0) {
    statuses.push("payment_pending");
  }

  // Prepaid or PAYG edit with pending charge
  const hasPendingEdit = (nextDelivery?.updates || [])
    .some((u: any) => u.payment_status === "pending" && u.total_charge > 0);
  if (hasPendingEdit && !statuses.includes("payment_pending")) {
    statuses.push("payment_pending");
  }

  return statuses.length > 0 ? statuses : ["active"];
}
