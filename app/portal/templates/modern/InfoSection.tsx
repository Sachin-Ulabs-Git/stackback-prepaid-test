import { useState } from "react";
import { formatPrice } from "~/portal/utils/format";
import styles from "./InfoSection.module.css";

interface InfoSectionProps {
  customer: string;
  customerEmail: string;
  shippingAddress: {
    line1: string;
    line2: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    phone: string;
  } | null;
  subscriptionType: "subscription" | "bundle";
  paymentMethod: string | null;
  subtotalAmount: number;
  shippingCost: number;
  taxAmount: number;
  totalAmount: number;
  taxesIncluded: boolean;
  currency: string;
}

export default function InfoSection({
  customer,
  customerEmail,
  shippingAddress,
  subscriptionType,
  paymentMethod,
  subtotalAmount,
  shippingCost,
  taxAmount,
  totalAmount,
  taxesIncluded,
  currency,
}: InfoSectionProps) {
  const [open, setOpen] = useState(false);

  const paymentLabel =
    paymentMethod === "prepaid"
      ? "Prepaid"
      : paymentMethod === "pay_as_you_go"
        ? "Pay as you go"
        : paymentMethod || "—";

  return (
    <div className={styles.card}>
      <button className={styles.toggleBtn} onClick={() => setOpen((v) => !v)}>
        <span className={styles.toggleLeft}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M8 8C9.657 8 11 6.657 11 5C11 3.343 9.657 2 8 2C6.343 2 5 3.343 5 5C5 6.657 6.343 8 8 8Z"
              stroke="#94a3b8"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M13.333 14C13.333 11.054 10.946 8.667 8 8.667C5.054 8.667 2.667 11.054 2.667 14"
              stroke="#94a3b8"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span className={styles.toggleTitle}>Customer &amp; Delivery Info</span>
        </span>
        {open ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M12 10L8 6L4 10" stroke="#64748b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path d="M4 6L8 10L12 6" stroke="#64748b" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>

      {open && (
        <div className={styles.content}>
          <div className={styles.grid}>
            {/* Column 1 — Customer Details */}
            <div>
              <div className={styles.columnTitle}>Customer Details</div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Customer Name</span>
                <span className={styles.infoValue}>{customer}</span>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Email Address</span>
                <a className={styles.emailLink} href={`mailto:${customerEmail}`}>
                  {customerEmail}
                </a>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Phone</span>
                <span className={styles.infoValue}>
                  {shippingAddress?.phone || "\u2014"}
                </span>
              </div>
            </div>

            {/* Column 2 — Delivery Address */}
            <div>
              <div className={styles.columnTitle}>Delivery Address</div>
              {shippingAddress ? (
                <>
                  <div className={styles.infoRow}>
                    <span className={styles.infoLabel}>Address</span>
                    <span className={styles.infoValue}>
                      {shippingAddress.line1}
                      {shippingAddress.line2 ? `, ${shippingAddress.line2}` : ""}
                    </span>
                  </div>
                  <div className={styles.infoRow}>
                    <span className={styles.infoLabel}>City, State ZIP</span>
                    <span className={styles.infoValue}>
                      {shippingAddress.city}, {shippingAddress.state}{" "}
                      {shippingAddress.postalCode}
                    </span>
                  </div>
                  <div className={styles.infoRow}>
                    <span className={styles.infoLabel}>Country</span>
                    <span className={styles.infoValue}>{shippingAddress.country}</span>
                  </div>
                </>
              ) : (
                <span className={styles.noAddress}>No address on file</span>
              )}
            </div>

            {/* Column 3 — Order Summary */}
            <div>
              <div className={styles.columnTitle}>Order Summary</div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Type</span>
                <span className={styles.infoValue}>
                  {subscriptionType.charAt(0).toUpperCase() + subscriptionType.slice(1)}
                </span>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Payment</span>
                <span className={styles.infoValue}>{paymentLabel}</span>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Subtotal</span>
                <span className={styles.infoValue}>{formatPrice(subtotalAmount, currency)}</span>
              </div>
              <div className={styles.infoRow}>
                <span className={styles.infoLabel}>Shipping Fee</span>
                <span className={styles.infoValue}>
                  {shippingCost > 0 ? formatPrice(shippingCost, currency) : "Free"}
                </span>
              </div>
              {!taxesIncluded && (
                <div className={styles.infoRow}>
                  <span className={styles.infoLabel}>Tax</span>
                  <span className={styles.infoValue}>{formatPrice(taxAmount, currency)}</span>
                </div>
              )}
              <div className={styles.divider} />
              <div className={styles.totalRow}>
                <span>Total</span>
                <span>{formatPrice(totalAmount, currency)}</span>
              </div>
              {taxesIncluded && taxAmount > 0 ? (
                <div className={styles.taxNote}>Taxes included</div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
