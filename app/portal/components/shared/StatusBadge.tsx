import styles from "./StatusBadge.module.css";

const statusStyles: Record<string, string> = {
  active: styles.active,
  complete: styles.active,
  fulfilled: styles.active,
  scheduled: styles.upcomingPayment,
  paid: styles.active,
  pending: styles.paymentPending,
  payment_pending: styles.paymentDue,
  payment_due: styles.paymentPending,
  upcoming_payment: styles.upcomingPayment,
  paused: styles.paused,
  cancelled: styles.cancelled,
};

const labels: Record<string, string> = {
  active: "Active",
  complete: "Complete",
  fulfilled: "Fulfilled",
  scheduled: "Scheduled",
  paid: "Paid",
  pending: "Pending",
  payment_pending: "Payment Pending",
  payment_due: "Payment Due",
  upcoming_payment: "Upcoming Payment",
  paused: "Paused",
  cancelled: "Cancelled",
};

export default function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`${styles.badge} ${statusStyles[status] || styles.default}`}>
      {labels[status] || status}
    </span>
  );
}
