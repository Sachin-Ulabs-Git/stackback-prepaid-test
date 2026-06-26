import styles from "./FlashSalePage.module.css";

type Props = {
  visible: boolean;
  maxDiscount: number;
  onAccept: () => void;
  onDismiss: () => void;
};

export default function SubscribeNudgePill({ visible, maxDiscount, onAccept, onDismiss }: Props) {
  return (
    <div className={`${styles.nudge} ${visible ? styles.nudgeVisible : ""}`} role="status" aria-hidden={!visible}>
      <span className={styles.nudgeIcon} aria-hidden="true">🔒</span>
      <button type="button" className={styles.nudgeBody} onClick={onAccept}>
        <div className={styles.nudgeHeadline}>Lock this flash price forever</div>
        <div className={styles.nudgeSub}>
          Subscribe & save an extra {maxDiscount}% on every order →
        </div>
      </button>
      <button
        type="button"
        className={styles.nudgeDismiss}
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        aria-label="Dismiss"
      >
        ✕
      </button>
    </div>
  );
}
