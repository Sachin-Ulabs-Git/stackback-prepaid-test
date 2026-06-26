import { useTemplate } from "~/portal/context/PortalContext";
import styles from "./AnnouncementBar.module.css";

export default function AnnouncementBar() {
  const { announcement_bar } = useTemplate();

  if (!announcement_bar.show) return null;

  return (
    <div
      className={styles.bar}
      style={{ backgroundColor: announcement_bar.background_color, color: announcement_bar.text_color }}
    >
      <span>{announcement_bar.text}</span>
    </div>
  );
}
