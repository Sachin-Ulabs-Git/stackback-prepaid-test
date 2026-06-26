import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { formatPrice, formatDateShort } from "~/portal/utils/format";
import styles from "./TransactionHistorySection.module.css";

interface Action {
  type: string;
  detail: string;
}

interface Transaction {
  id: string;
  date: string;
  orderId: string;
  amount: number;
  currency: string;
  status: "paid" | "pending" | "refunded";
  type: "contract_purchase" | "payg_renewal" | "edit_transaction";
  actions: Action[];
}

// Pill label + class per action type. Class names match CSS-module selectors
// below; falling back to `.actionChipNeutral` if an unknown type sneaks in.
const ACTION_LABELS: Record<string, { text: string; cls: string }> = {
  subscription_purchase: { text: "Subscription", cls: "actionChipSub" },
  onetime_purchase: { text: "One-time", cls: "actionChipOnetime" },
  bundle_subscription: { text: "Bundle Sub", cls: "actionChipBundleSub" },
  bundle_onetime: { text: "Bundle", cls: "actionChipBundle" },
  payg_renewal: { text: "Renewal", cls: "actionChipRenewal" },
  swap: { text: "Swap", cls: "actionChipSwap" },
  add_item: { text: "Add", cls: "actionChipAdd" },
  remove_item: { text: "Remove", cls: "actionChipRemove" },
  quantity_change: { text: "Qty", cls: "actionChipAdd" },
};

interface Props {
  transactions: Transaction[];
}

export default function TransactionHistorySection({ transactions }: Props) {
  const [expanded, setExpanded] = useState(false);
  if (!transactions || transactions.length === 0) return null;
  const visible = expanded ? transactions : transactions.slice(0, 3);

  return (
    <div className={styles.wrapper}>
      <h3 className={styles.heading}>
        <span className={styles.headingDot} /> TRANSACTION HISTORY
      </h3>
      <div className={styles.card}>
        <div className={styles.summaryStrip}>
          <span>
            {transactions.length} transaction{transactions.length === 1 ? "" : "s"}
          </span>
        </div>

        {visible.map((tx, i) => (
          <TransactionRow key={tx.id} tx={tx} isLast={i === visible.length - 1 && transactions.length <= 3} />
        ))}

        {transactions.length > 3 ? (
          <button className={styles.expandBtn} onClick={() => setExpanded((v) => !v)}>
            {expanded ? "Show Less" : `Show All ${transactions.length} Transactions`}
            {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function TransactionRow({ tx, isLast }: { tx: Transaction; isLast: boolean }) {
  const statusCls =
    tx.status === "paid"
      ? styles.statusPaid
      : tx.status === "refunded"
        ? styles.statusRefunded
        : styles.statusPending;

  return (
    <div className={`${styles.row} ${isLast ? styles.rowLast : ""}`}>
      <div className={styles.rowTop}>
        <div className={styles.rowLeft}>
          <span className={styles.date}>{formatDateShort(tx.date) || "—"}</span>
          {tx.orderId ? <span className={styles.orderId}>{tx.orderId}</span> : null}
        </div>
        <div className={styles.rowRight}>
          <span className={styles.amount}>{formatPrice(tx.amount, tx.currency)}</span>
          <span className={`${styles.statusBadge} ${statusCls}`}>{tx.status}</span>
        </div>
      </div>

      {tx.actions.length > 0 ? (
        <div className={styles.actions}>
          {tx.actions.map((a, j) => {
            const cfg = ACTION_LABELS[a.type] || { text: a.type, cls: "actionChipNeutral" };
            const chipCls = (styles as Record<string, string>)[cfg.cls] || styles.actionChipNeutral;
            return (
              <div key={j} className={styles.actionRow}>
                <span className={`${styles.actionChip} ${chipCls}`}>{cfg.text}</span>
                <span className={styles.actionDetail}>{a.detail}</span>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
