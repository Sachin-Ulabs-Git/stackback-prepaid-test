import { useState } from "react";
import { api } from "~/portal/api/client";
import styles from "./RescheduleDrawerContent.module.css";

interface Props {
  subscription: any;
  deliveryIndex: number;
  currency: string;
  onClose: () => void;
}

function formatDateDisplay(date: Date): string {
  return date.toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}

function formatDateShort(date: Date): string {
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatDateFull(dateStr: string): string {
  try { return new Date(dateStr).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }); }
  catch { return dateStr; }
}

function formatDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function RescheduleDrawerContent({ subscription, deliveryIndex, currency, onClose }: Props) {
  const timeline = subscription.timeline || [];
  const timelineEntry = timeline[deliveryIndex];
  const currentDate = timelineEntry?.datetime ? new Date(timelineEntry.datetime) : null;

  const [newDate, setNewDate] = useState<string | null>(null);
  const [mode, setMode] = useState<"current" | "shift_all">("current");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const minDate = new Date();
  minDate.setDate(minDate.getDate() + 1);
  const minDateStr = formatDateInput(minDate);

  const deltaDays = newDate && currentDate
    ? Math.round((new Date(newDate).getTime() - currentDate.getTime()) / (1000 * 60 * 60 * 24))
    : 0;
  const deltaText = deltaDays > 0
    ? `+${deltaDays} day${deltaDays !== 1 ? "s" : ""}`
    : deltaDays < 0
      ? `${deltaDays} day${deltaDays !== -1 ? "s" : ""}`
      : "0 days";

  const handleSubmit = async () => {
    if (!newDate || !currentDate) return;
    setSubmitting(true);
    setError(null);

    try {
      // Preserve original delivery time on the new date
      const picked = new Date(newDate);
      picked.setUTCHours(currentDate.getUTCHours());
      picked.setUTCMinutes(currentDate.getUTCMinutes());
      picked.setUTCSeconds(currentDate.getUTCSeconds());
      picked.setUTCMilliseconds(currentDate.getUTCMilliseconds());

      const result = await api.reschedule({
        subscriptionId: subscription.id,
        subscriptionType: subscription.type,
        deliveryIndex,
        newDate: picked.toISOString(),
        rescheduleMode: mode,
      });

      if (result.success) {
        setSuccess(true);
      } else {
        setError(result.error || "Failed to reschedule delivery");
      }
    } catch (err: any) {
      setError(err.message || "Something went wrong");
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div className={styles.successContainer}>
        <div className={styles.successIcon}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
            <path d="M20 6L9 17L4 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <div className={styles.successTitle}>Delivery Rescheduled</div>
        <div className={styles.successText}>
          {mode === "shift_all"
            ? "All future deliveries have been shifted to their new dates."
            : `Delivery has been moved to ${formatDateFull(newDate!)}.`}
        </div>
        <button className={styles.doneBtn} onClick={onClose}>Done</button>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.infoBanner}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" className={styles.infoIcon}>
          <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 5V8.5M8 11h.01" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
        <div>
          <span className={styles.infoBannerTitle}>Rescheduling Info</span>
          <span className={styles.infoBannerText}>You can move this delivery to a new date. Choose whether to shift only this order or all future deliveries.</span>
        </div>
      </div>

      <div className={styles.currentCard}>
        <span className={styles.currentLabel}>Current Delivery Date</span>
        <span className={styles.currentDate}>{currentDate ? formatDateDisplay(currentDate) : "Not set"}</span>
      </div>

      <div className={styles.section}>
        <label className={styles.sectionLabel}>New Delivery Date</label>
        <input
          type="date"
          className={styles.dateInput}
          min={minDateStr}
          value={newDate || ""}
          onChange={(e) => { setNewDate(e.target.value || null); setError(null); }}
        />
      </div>

      {newDate && (
        <>
          <div className={`${styles.delta} ${styles.deltaPending}`}>
            <span className={styles.deltaText}>
              {currentDate && formatDateShort(currentDate)} → {formatDateShort(new Date(newDate))} <strong>({deltaText})</strong>
            </span>
          </div>

          <div className={styles.section}>
            <label className={styles.sectionLabel}>Reschedule Mode</label>
            <label className={`${styles.modeCard} ${mode === "current" ? styles.modeSelected : ""}`}>
              <input type="radio" name="reschedule-mode" value="current" checked={mode === "current"} onChange={() => setMode("current")} />
              <div className={styles.modeContent}>
                <span className={styles.modeTitle}>This delivery only</span>
                <span className={styles.modeDesc}>Only this delivery moves to the new date</span>
              </div>
            </label>
            <label className={`${styles.modeCard} ${mode === "shift_all" ? styles.modeSelected : ""}`}>
              <input type="radio" name="reschedule-mode" value="shift_all" checked={mode === "shift_all"} onChange={() => setMode("shift_all")} />
              <div className={styles.modeContent}>
                <span className={styles.modeTitle}>Shift all future deliveries</span>
                <span className={styles.modeDesc}>All future deliveries shift by {deltaText}</span>
              </div>
            </label>
          </div>

          <div className={styles.summaryCard}>
            <div className={styles.summaryContent}>
              <span className={styles.summaryLabel}>Summary</span>
              <span className={styles.summaryText}>
                Moving delivery from <strong>{currentDate ? formatDateFull(formatDateInput(currentDate)) : "—"}</strong> to <strong>{formatDateFull(newDate)}</strong>
              </span>
              <span className={styles.summaryMode}>
                {mode === "current" ? "This delivery only" : "All future deliveries shifted"}
              </span>
            </div>
          </div>

          {error && <div className={styles.error}>{error}</div>}

          <button className={styles.confirmBtn} onClick={handleSubmit} disabled={submitting}>
            {submitting ? "Rescheduling..." : (
              <>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path d="M13.5 4.5L6.5 11.5L3 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                Confirm Reschedule
              </>
            )}
          </button>
        </>
      )}
    </div>
  );
}
