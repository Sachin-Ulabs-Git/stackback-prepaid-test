// app/types/plan-option.ts
// Shared types for Plan Option Modal used by Subscribe and Bundle pages

export interface FreebieItem {
  nthOrder: number;
  productId: string;
  variantId: string;
  productTitle: string;
  productHandle: string;
  productImage?: string;
}

/**
 * Form data structure used internally by PlanOptionModal
 * This is the "flat" form state for easier input handling
 */
export interface PlanOptionFormData {
  title: string;
  tagString: string;
  tagColor: string;
  planFreqValue: string;
  planFreqUnit: string;
  planDuration: string;
  plan_type: boolean; // false = Fixed Duration, true = Customer Choice
  minDeliveries: string;
  maxDeliveries: string;
  subtype_prepaid: boolean;
  subtype_pay_as_you_go: boolean;
  discountType: string; // "none" | "percentage"
  discountValue: string;
  freebies: FreebieItem[];
  image: { url: string; fileId: string } | null;
}

/**
 * Processed option data returned by onSave callback
 * This is the "nested" structure stored in formState.options
 */
export interface PlanOptionData {
  title: string;
  tag: { label: string; color: string };
  planFreq: { value: number; unit: string };
  planDuration: number | null;
  plan_type: boolean;
  minDeliveries?: number;
  maxDeliveries?: number;
  subtype_prepaid: boolean;
  subtype_pay_as_you_go: boolean;
  discount?: { type: string; value: number };
  freebies: FreebieItem[];
  image: { url: string; fileId: string } | null;
}

/**
 * Default form values for new plan options
 */
export const DEFAULT_PLAN_OPTION_FORM: PlanOptionFormData = {
  title: "",
  tagString: "",
  tagColor: "#4085F2",
  planFreqValue: "1",
  planFreqUnit: "months",
  planDuration: "1",
  plan_type: false, // Fixed Duration by default
  minDeliveries: "2",
  maxDeliveries: "12",
  subtype_prepaid: true, // Prepaid enabled by default
  subtype_pay_as_you_go: false,
  discountType: "none",
  discountValue: "",
  freebies: [],
  image: null,
};

/**
 * Convert PlanOptionData (nested) to PlanOptionFormData (flat)
 * Used when editing an existing option
 */
export function toFormData(option: PlanOptionData): PlanOptionFormData {
  return {
    title: option.title,
    tagString: option.tag?.label || "",
    tagColor: option.tag?.color || "#4085F2",
    planFreqValue: String(option.planFreq?.value || 1),
    planFreqUnit: option.planFreq?.unit || "months",
    planDuration: String(option.planDuration || 1),
    plan_type: option.plan_type ?? false,
    minDeliveries: String((option as any).minDeliveries || (option as any).subtype_config?.min_duration || 2),
    maxDeliveries: String((option as any).maxDeliveries || (option as any).subtype_config?.max_duration || 12),
    subtype_prepaid: option.subtype_prepaid ?? (option as any).subtype_config?.prepaid ?? true,
    subtype_pay_as_you_go: option.subtype_pay_as_you_go ?? (option as any).subtype_config?.pay_as_you_go ?? false,
    discountType: option.discount?.type || "none",
    discountValue: option.discount?.value !== undefined ? String(option.discount.value) : "",
    freebies: option.freebies || [],
    image: option.image || null,
  };
}

/**
 * Convert PlanOptionFormData (flat) to PlanOptionData (nested)
 * Used when saving the option
 */
export function toOptionData(form: PlanOptionFormData): PlanOptionData {
  return {
    title: form.title,
    tag: { label: form.tagString, color: form.tagColor },
    planFreq: { value: Number(form.planFreqValue), unit: form.planFreqUnit },
    planDuration: form.plan_type === false ? Number(form.planDuration) : null,
    plan_type: form.plan_type,
    minDeliveries: form.plan_type ? Number(form.minDeliveries) || 2 : undefined,
    maxDeliveries: form.plan_type ? Number(form.maxDeliveries) || 12 : undefined,
    subtype_prepaid: form.subtype_prepaid,
    subtype_pay_as_you_go: form.subtype_pay_as_you_go,
    discount:
      form.discountType === "none"
        ? undefined
        : { type: form.discountType, value: Number(form.discountValue) || 0 },
    freebies: form.plan_type === false ? (form.freebies || []) : [],
    image: form.image || null,
  };
}
