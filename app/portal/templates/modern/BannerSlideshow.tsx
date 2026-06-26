import { useState, useEffect, useRef } from "react";
import { usePortal } from "~/portal/context/PortalContext";
import styles from "./BannerSlideshow.module.css";

interface Slide {
  title: string;
  subtitle: string;
  desktopImage: string;
  mobileImage: string;
  ctaText: string;
  ctaLink: string;
}

export default function BannerSlideshow() {
  const portal = usePortal();
  const slides: Slide[] = portal.bannerSlides || [];
  const [activeIndex, setActiveIndex] = useState(0);
  const timerRef = useRef<any>(null);

  useEffect(() => {
    if (slides.length <= 1) return;
    timerRef.current = setInterval(() => {
      setActiveIndex(prev => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(timerRef.current);
  }, [slides.length]);

  if (slides.length === 0) return null;

  const goToSlide = (idx: number) => {
    setActiveIndex(idx);
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setActiveIndex(prev => (prev + 1) % slides.length);
    }, 5000);
  };

  return (
    <section className={styles.section}>
      <div className={styles.track}>
        {slides.map((slide, idx) => {
          const hasImg = !!slide.desktopImage;
          return (
          <div key={idx} className={`${styles.slide} ${idx === activeIndex ? styles.slideActive : ""} ${hasImg ? styles.hasImage : ""}`}>
            {hasImg && (
              <picture>
                {slide.mobileImage && (
                  <source media="(max-width: 768px)" srcSet={slide.mobileImage} />
                )}
                <img src={slide.desktopImage} alt={slide.title || "Banner"} className={styles.image} />
              </picture>
            )}
            <div className={styles.content}>
              <div className={styles.text}>
                {slide.title && <div className={styles.title}>{slide.title}</div>}
                {slide.subtitle && <div className={styles.subtitle}>{slide.subtitle}</div>}
              </div>
              {slide.ctaText && slide.ctaLink && (
                <a href={slide.ctaLink} target="_blank" rel="noopener noreferrer" className={styles.cta}>
                  {slide.ctaText}
                </a>
              )}
            </div>
          </div>
          );
        })}
      </div>
      {slides.length > 1 && (
        <div className={styles.dots}>
          {slides.map((_, idx) => (
            <button
              key={idx}
              className={`${styles.dot} ${idx === activeIndex ? styles.dotActive : ""}`}
              onClick={() => goToSlide(idx)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
