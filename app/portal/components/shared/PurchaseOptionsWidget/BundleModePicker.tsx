import styles from "./BundleModePicker.module.css";

interface Props {
  mode: string;
  setMode: (mode: string) => void;
  finalPrice: string; // pre-formatted price string
  maxSubDiscount: number;
}

export default function BundleModePicker({ mode, setMode, finalPrice, maxSubDiscount }: Props) {
  return (
    <div className={styles.container}>
      <div className={styles.divider}>
        <div className={styles.dividerLine} />
        <div className={styles.dividerText}>HOW DO YOU WANT TO BUY?</div>
        <div className={styles.dividerLine} />
      </div>
      <div className={styles.cards}>
        <div
          className={`${styles.card} ${mode === "onetime" ? styles.cardOnetimeSelected : styles.cardOnetime}`}
          onClick={() => setMode("onetime")}
        >
          <div className={`${styles.radio} ${mode === "onetime" ? styles.radioOnetimeChecked : ""}`} />
          <div className={styles.label}>One-time</div>
          <div className={styles.priceOnetime}>{finalPrice}</div>
          <div className={styles.note}>No commitment</div>
        </div>
        <div
          className={`${styles.card} ${mode === "subscribe" ? styles.cardSubscribeSelected : styles.cardSubscribe}`}
          onClick={() => setMode("subscribe")}
        >
          {mode === "subscribe" && <div className={styles.accentBar} style={{ opacity: 1 }} />}
          {mode !== "subscribe" && <div className={styles.accentBar} style={{ opacity: 0 }} />}
          <div className={`${styles.radio} ${mode === "subscribe" ? styles.radioSubscribeChecked : ""}`} />
          <div className={styles.label}>Subscribe</div>
          {maxSubDiscount > 0 ? (
            <>
              <div className={styles.priceSubscribe}>Extra {maxSubDiscount}% off</div>
              <div className={styles.note}>on bundle price</div>
            </>
          ) : (
            <div className={styles.note}>Subscribe & save</div>
          )}
        </div>
      </div>
    </div>
  );
}
