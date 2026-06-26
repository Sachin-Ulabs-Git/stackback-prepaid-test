import styles from "./ActionsSection.module.css";

interface ActionsSectionProps {
  isPaused: boolean;
  planStatus: string;
  cancellationRequestedAt?: string | null;
  actionLoading?: boolean;
  onPauseResume: () => void;
  onCancel: () => void;
}

export default function ActionsSection({
  isPaused,
  planStatus,
  cancellationRequestedAt,
  actionLoading,
  onPauseResume,
  onCancel,
}: ActionsSectionProps) {
  if (planStatus === "cancelled" || planStatus === "complete") {
    return null;
  }

  return (
    <div className={styles.card}>
      <div className={styles.title}>Actions</div>
      <div className={styles.subtitle}>Manage your subscription</div>
      <div className={styles.actions}>
        <button className={styles.pauseBtn} onClick={onPauseResume} disabled={actionLoading}>
          {isPaused ? (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path
                d="M4 2L14 8L4 14V2Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <rect
                x="3"
                y="2"
                width="4"
                height="12"
                rx="1"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="9"
                y="2"
                width="4"
                height="12"
                rx="1"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
          {actionLoading
            ? (isPaused ? "Resuming..." : "Pausing...")
            : (isPaused ? "Resume Subscription" : "Pause Subscription")}
        </button>
        {cancellationRequestedAt ? (
          <span className={styles.cancelRequestedBadge}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
              <path d="M8 5V8.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              <circle cx="8" cy="11" r="0.75" fill="currentColor" />
            </svg>
            Cancellation Requested
          </span>
        ) : (
          <button className={styles.cancelBtn} onClick={onCancel}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path
                d="M12 4L4 12M4 4L12 12"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Cancel Subscription
          </button>
        )}
      </div>
    </div>
  );
}
