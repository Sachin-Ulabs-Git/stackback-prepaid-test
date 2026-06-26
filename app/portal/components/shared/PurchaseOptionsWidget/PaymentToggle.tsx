import styles from "./PaymentToggle.module.css";

interface Props {
  value: string;
  onChange: (val: string) => void;
}

export default function PaymentToggle({ value, onChange }: Props) {
  return (
    <div className={styles.container}>
      {["prepaid", "payg"].map(p => (
        <button
          key={p}
          className={`${styles.btn} ${value === p ? styles.selected : styles.unselected}`}
          onClick={() => onChange(p)}
        >
          {p === "prepaid" ? "Prepaid" : "Pay as you go"}
        </button>
      ))}
    </div>
  );
}
