import { useState, useEffect } from "react";
import { api } from "~/portal/api/client";
import styles from "./CancelDrawerContent.module.css";

const CANCEL_REASONS = [
  "Too expensive",
  "Not using the product enough",
  "Found a better alternative",
  "Quality issues",
  "Delivery issues",
  "Other",
];

interface Props {
  subscriptionId: string;
  subscriptionType: string;
  onClose: () => void;
}

export default function CancelDrawerContent({ subscriptionId, subscriptionType, onClose }: Props) {
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [policy, setPolicy] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    api.getCancellationPolicy()
      .then((data: any) => {
        if (data.success && data.cancellation_policy) {
          setPolicy(data.cancellation_policy);
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async () => {
    if (!reason) return;
    setSubmitting(true);
    setError(null);

    try {
      const result = await api.cancelSubscription({
        subscriptionId,
        subscriptionType,
        reason,
        notes,
      });

      if (result.success) {
        setSuccess(true);
      } else {
        setError(result.error || "Failed to submit cancellation request");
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
        <div className={styles.successTitle}>Request Submitted</div>
        <div className={styles.successText}>
          Your cancellation request has been submitted. Our team will review and process it shortly.
        </div>
        <button className={styles.doneBtn} onClick={onClose}>Done</button>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      {policy && (
        <div className={styles.policyCard}>
          <div className={styles.policyTitle}>Cancellation Policy</div>
          <div className={styles.policyText}>{policy}</div>
        </div>
      )}

      <div className={styles.field}>
        <label className={styles.label}>Reason for cancellation</label>
        <select
          className={styles.select}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        >
          <option value="">Select a reason...</option>
          {CANCEL_REASONS.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
      </div>

      <div className={styles.field}>
        <label className={styles.label}>Additional notes (optional)</label>
        <textarea
          className={styles.textarea}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Tell us more about why you'd like to cancel..."
        />
      </div>

      {error && <div className={styles.error}>{error}</div>}

      <button
        className={styles.submitBtn}
        onClick={handleSubmit}
        disabled={!reason || submitting}
      >
        {submitting ? "Submitting..." : "Request Cancellation"}
      </button>
    </div>
  );
}
