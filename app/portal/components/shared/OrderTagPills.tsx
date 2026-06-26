import { ArrowRight } from "lucide-react";
import type { OrderType } from "~/portal/api/types";
import styles from "./OrderTagPills.module.css";

interface Props {
  orderType: OrderType;
  tags: string[];
  linkedSubscriptionId: string | null;
  linkedType: "subscription" | "bundle" | null;
}

function orderTypeClass(type: Exclude<OrderType, null>): string {
  // "Subscription" + "Bundle Subscription" → blue; "One-time Bundle" → purple (per spec L2202-2204)
  return type === "One-time Bundle" ? styles.pillPurple : styles.pillBlue;
}

function tagClass(tag: string): string {
  if (tag === "Prepaid") return styles.pillIndigo;
  if (tag === "Mixed") return styles.pillAmber;
  return styles.pillSlate;
}

export default function OrderTagPills({ orderType, tags, linkedSubscriptionId, linkedType }: Props) {
  if (!orderType && tags.length === 0 && !linkedSubscriptionId) return null;

  // linkedType drives routing + label. Server resolves it via (1) the
  // `_subscription_type` line-item attribute on edit/renewal orders, then
  // (2) `_bundle_code` presence on initial bundle contracts, then (3) the
  // `_sb_subscription=true` flag on initial subscription contracts, then
  // (4) order tags (`bundle-id-{N}` / `id-{N}`) as the final fallback.
  const detailType = linkedType || "subscription";
  const detailLabel = detailType === "bundle" ? "Bundle" : "Subscription";
  const detailHref = linkedSubscriptionId
    ? `/apps/stackback-portal/${detailType}/${linkedSubscriptionId}`
    : null;

  const handleDetailClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!detailHref) return;
    // SPA-style navigation: push URL + notify App.tsx's route listener so the
    // detail page mounts without a full reload. Default anchor behavior still
    // runs on right-click / middle-click / copy-link.
    e.preventDefault();
    history.pushState(null, "", detailHref);
    document.dispatchEvent(new CustomEvent("portal:navchange"));
  };

  return (
    <div className={styles.row}>
      {orderType && (
        <span className={`${styles.pill} ${orderTypeClass(orderType)}`}>{orderType}</span>
      )}
      {tags.map((tag, i) => (
        <span key={i} className={`${styles.pill} ${tagClass(tag)}`}>{tag}</span>
      ))}
      {detailHref ? (
        <a
          href={detailHref}
          onClick={handleDetailClick}
          className={styles.pillLinked}
        >
          <ArrowRight size={10} />
          {detailLabel} #{linkedSubscriptionId}
        </a>
      ) : null}
    </div>
  );
}
