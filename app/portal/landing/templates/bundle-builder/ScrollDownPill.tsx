import styles from "./ScrollDownPill.module.css";

interface Props {
  visible: boolean;
  onClick: () => void;
}

export default function ScrollDownPill({ visible, onClick }: Props) {
  return (
    <div className={`${styles.wrap} ${visible ? styles.visible : ""}`}>
      <div className={styles.glow} />
      <button className={styles.pill} onClick={onClick}>
        <span>Subscribe & save more</span>
        <span className={styles.arrow}>↓</span>
      </button>
    </div>
  );
}
