import styles from "./DetailsFooter.module.css";

export default function DetailsFooter() {
  return (
    <div className={styles.footer}>
      <div className={styles.row}>
        <span className={styles.label}>Powered by</span>
        <div className={styles.logo}>
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
            <path
              d="M5.5 1L2 6H5L4.5 9L8 4H5L5.5 1Z"
              fill="#ffffff"
              stroke="#ffffff"
              strokeWidth="0.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <span className={styles.brand}>StackBack</span>
      </div>
    </div>
  );
}
