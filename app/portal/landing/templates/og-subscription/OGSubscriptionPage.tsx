import { useState } from "react";
import { ChevronDown, ChevronUp, ChevronLeft, Zap } from "lucide-react";
import { usePortal } from "~/portal/context/PortalContext";
import { buildLandingCSSVars } from "~/portal/landing/utils/landing-theme";
import ProductBlock from "./ProductBlock";
import styles from "./OGSubscriptionPage.module.css";

const cx = "max-w-6xl mx-auto px-4 sm:px-6";

function Banner({ desktop, mobile, alt }: { desktop?: string; mobile?: string; alt: string }) {
  if (!desktop && !mobile) return null;
  return (
    <div className={styles.banner}>
      {desktop && <img src={desktop} alt={alt} className={`${styles.bannerImg} ${styles.bannerDesktop}`} />}
      {mobile && <img src={mobile} alt={alt} className={`${styles.bannerImg} ${styles.bannerMobile}`} />}
      {!mobile && desktop && <img src={desktop} alt={alt} className={`${styles.bannerImg} ${styles.bannerMobile}`} />}
    </div>
  );
}

export default function OGSubscriptionPage() {
  const portal = usePortal();
  const landing = portal.landing ?? {};
  const settings = landing.settings ?? {};

  const benefits: Array<{ icon?: string; title: string; description: string }> =
    settings?.benefits?.items ?? [];

  const sortedProductDetails = [...(landing.productDetails ?? settings?.product_details?.items ?? [])].sort(
    (a: any, b: any) => (a.order ?? 0) - (b.order ?? 0),
  );
  const sortedFaq = [...(landing.faq ?? settings?.faq?.items ?? [])].sort(
    (a: any, b: any) => (a.order ?? 0) - (b.order ?? 0),
  );

  const [openDetailIdx, setOpenDetailIdx] = useState<number | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(null);

  const widgetThemeVars = buildLandingCSSVars(portal.widgetConfig?.theme, settings?.alerts);
  const cssVars = {
    ...widgetThemeVars,
    "--landing-max-width": `${settings?.layout?.maxWidth ?? 1200}px`,
    "--landing-font-heading": settings?.typography?.headingFont ?? "system-ui, sans-serif",
    "--landing-font-body": settings?.typography?.bodyFont ?? "system-ui, sans-serif",
  } as React.CSSProperties;

  return (
    <div className={styles.page} style={cssVars}>
      {/* Back-to-dashboard link — flush to the left edge of the viewport. */}
      <a href="/apps/stackback-portal" className={styles.backLink}>
        <ChevronLeft size={14} />
        <span>Back to dashboard</span>
      </a>

      <Banner
        desktop={landing.bannerOne?.desktop}
        mobile={landing.bannerOne?.mobile}
        alt="Banner 1"
      />

      <div className={`${cx} ${(landing.bannerOne?.desktop || landing.bannerOne?.mobile) ? styles.productBlockPadded : ""}`}>
        <ProductBlock />
      </div>

      {/* Why Subscribe */}
      {benefits.length > 0 && (
        <section className="py-10 sm:py-14">
          <div className={cx}>
            <h2 className={styles.whySectionTitle}>{settings?.benefits?.title ?? "Why subscribe?"}</h2>
            <div className={styles.whyGrid} style={{ "--why-cols": Math.min(benefits.length, 4) } as React.CSSProperties}>
              {benefits.map((item, i) => (
                <div key={i} className={styles.whyCard}>
                  {item.icon && (
                    <div className={styles.whyIcon}>
                      {typeof item.icon === "object" && item.icon.url
                        ? <img src={item.icon.url} alt="" className={styles.whyIconImg} />
                        : item.icon}
                    </div>
                  )}
                  <p className={styles.whyCardTitle}>{item.title}</p>
                  <p className={styles.whyCardDesc}>{item.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <Banner
        desktop={landing.bannerTwo?.desktop}
        mobile={landing.bannerTwo?.mobile}
        alt="Banner 2"
      />

      {/* Product Details Accordion */}
      {sortedProductDetails.length > 0 && (
        <section className="py-10 sm:py-14 bg-slate-50">
          <div className={cx}>
            <h2 className={styles.accordionSectionTitle}>Product details</h2>
            <div className={styles.accordionList}>
              {sortedProductDetails.map((item: any, i: number) => {
                const isOpen = openDetailIdx === i;
                return (
                  <div key={i} className={styles.accordionItem}>
                    <button
                      className={styles.accordionHeader}
                      onClick={() => setOpenDetailIdx(isOpen ? null : i)}
                    >
                      <span className={styles.accordionHeaderTitle}>{item.title}</span>
                      {isOpen
                        ? <ChevronUp size={16} className={styles.accordionChevron} />
                        : <ChevronDown size={16} className={styles.accordionChevron} />
                      }
                    </button>
                    {isOpen && (
                      <div className={styles.accordionBody}>
                        <p className={styles.accordionBodyText}>{item.content}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* FAQ Accordion */}
      {sortedFaq.length > 0 && (
        <section className="py-10 sm:py-14">
          <div className={cx}>
            <h2 className={styles.accordionSectionTitle}>Got questions about subscription?</h2>
            <p className={styles.accordionSubtitle}>Let's dive in!</p>
            <div className={styles.accordionList}>
              {sortedFaq.map((item: any, i: number) => {
                const isOpen = openFaqIdx === i;
                return (
                  <div key={i} className={styles.accordionItem}>
                    <button
                      className={styles.accordionHeader}
                      onClick={() => setOpenFaqIdx(isOpen ? null : i)}
                    >
                      <span className={styles.accordionHeaderTitle}>{item.question}</span>
                      {isOpen
                        ? <ChevronUp size={16} className={styles.accordionChevron} />
                        : <ChevronDown size={16} className={styles.accordionChevron} />
                      }
                    </button>
                    {isOpen && (
                      <div className={styles.accordionBody}>
                        <p className={styles.accordionBodyText}>{item.answer}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* Footer */}
      <footer className="bg-slate-50 border-t border-slate-200 py-8">
        <div className={cx}>
          <div className="flex items-center justify-center gap-2">
            <span className={styles.footerLabel}>POWERED BY</span>
            <div className={styles.footerBrand}>
              <div className={styles.footerIcon}><Zap size={8} /></div>
              <span className={styles.footerBrandText}>StackBack</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
