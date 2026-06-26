import type { LucideIcon } from "lucide-react";
import styles from "./EmptyState.module.css";

interface Props {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export default function EmptyState({ icon: Icon, title, description, action }: Props) {
  return (
    <div className={styles.container}>
      <div className={styles.iconWrap}>
        <Icon size={24} className={styles.icon} />
      </div>
      <p className={styles.title}>{title}</p>
      {description && <p className={styles.description}>{description}</p>}
      {action}
    </div>
  );
}
