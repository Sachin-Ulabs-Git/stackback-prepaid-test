import { Check } from "lucide-react";
import styles from "./Toast.module.css";

interface Props {
  message: string | null;
  // "fixed" (default) anchors to the viewport — use on full-page portal and
  // landing surfaces. "contained" anchors to the nearest positioned ancestor
  // — use inside the theme-extension block so the toast appears on the
  // widget and not behind the theme's sticky header.
  variant?: "fixed" | "contained";
}

export default function Toast({ message, variant = "fixed" }: Props) {
  if (!message) return null;
  const positionClass = variant === "contained" ? styles.toastContained : styles.toastFixed;
  return (
    <div className={`${styles.toast} ${positionClass}`} role="status" aria-live="polite">
      <Check size={16} className={styles.toastIcon} />
      <span>{message}</span>
    </div>
  );
}
