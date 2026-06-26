import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import styles from "./Pagination.module.css";

interface Props {
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
}

export default function Pagination({ currentPage, totalPages, onPageChange }: Props) {
  if (totalPages <= 1) return null;

  const pages: (number | string)[] = [];
  for (let i = 1; i <= Math.min(5, totalPages); i++) pages.push(i);
  if (totalPages > 5) {
    pages.push("...");
    pages.push(totalPages);
  }

  return (
    <div className={styles.container}>
      <button onClick={() => onPageChange(1)} className={styles.navBtn} disabled={currentPage === 1}>
        <ChevronsLeft size={16} />
      </button>
      <button onClick={() => onPageChange(Math.max(1, currentPage - 1))} className={styles.navBtn} disabled={currentPage === 1}>
        <ChevronLeft size={14} />
      </button>
      {pages.map((page, i) => (
        <button
          key={i}
          onClick={() => typeof page === "number" && onPageChange(page)}
          className={`${styles.pageBtn} ${page === currentPage ? styles.active : typeof page === "number" ? styles.inactive : styles.ellipsis}`}
        >
          {page}
        </button>
      ))}
      <button onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))} className={styles.navBtn} disabled={currentPage === totalPages}>
        <ChevronRight size={14} />
      </button>
      <button onClick={() => onPageChange(totalPages)} className={styles.navBtn} disabled={currentPage === totalPages}>
        <ChevronsRight size={16} />
      </button>
    </div>
  );
}
