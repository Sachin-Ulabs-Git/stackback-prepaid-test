import { formatPrice } from "~/portal/utils/format";
import styles from "./ReplacingInfo.module.css";

interface Props {
  originalProduct: { title: string; price: number };
  newPrice: number;
  currency: string;
}

export default function ReplacingInfo({ originalProduct, newPrice, currency }: Props) {
  const diff = Math.abs(newPrice - originalProduct.price);
  const isMore = newPrice >= originalProduct.price;

  return (
    <div className={styles.box}>
      <p className={styles.label}>Replacing</p>
      <p className={styles.product}>
        {originalProduct.title} — {formatPrice(originalProduct.price, currency)}
      </p>
      <p className={`${styles.diff} ${isMore ? styles.diffUp : styles.diffDown}`}>
        Price difference: {isMore ? "+" : "-"}{formatPrice(diff, currency)}
      </p>
    </div>
  );
}
