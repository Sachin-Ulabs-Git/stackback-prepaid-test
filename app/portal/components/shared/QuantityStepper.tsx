import { Minus, Plus } from "lucide-react";
import styles from "./QuantityStepper.module.css";

interface Props {
  quantity: number;
  onQuantityChange: (qty: number) => void;
}

export default function QuantityStepper({ quantity, onQuantityChange }: Props) {
  return (
    <div className={styles.section}>
      <label className={styles.label}>Quantity</label>
      <div className={styles.wrap}>
        <button onClick={() => onQuantityChange(Math.max(1, quantity - 1))} className={styles.btn}>
          <Minus size={14} />
        </button>
        <span className={styles.value}>{quantity}</span>
        <button onClick={() => onQuantityChange(quantity + 1)} className={styles.btn}>
          <Plus size={14} />
        </button>
      </div>
    </div>
  );
}
