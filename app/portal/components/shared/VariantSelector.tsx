import styles from "./VariantSelector.module.css";

interface ProductOption {
  name: string;
  values: string[];
}

interface Props {
  options: ProductOption[];
  selectedOptions: Record<string, string>;
  onOptionChange: (optName: string, value: string) => void;
}

export default function VariantSelector({ options, selectedOptions, onOptionChange }: Props) {
  const multiValueOptions = options?.filter(o => o.values.length > 1) || [];
  if (multiValueOptions.length === 0) return null;

  return (
    <>
      {multiValueOptions.map(opt => (
        <div key={opt.name} className={styles.group}>
          <label className={styles.label}>{opt.name}</label>
          <div className={styles.values}>
            {opt.values.map(val => (
              <button
                key={val}
                onClick={() => onOptionChange(opt.name, val)}
                className={`${styles.btn} ${selectedOptions[opt.name] === val ? styles.active : styles.inactive}`}
              >
                {val}
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
