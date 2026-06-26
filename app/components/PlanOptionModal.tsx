// app/components/PlanOptionModal.tsx
// Reusable Plan Option Modal for Subscribe and Bundle pages

import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Modal,
  TextField,
  BlockStack,
  InlineStack,
  Text,
  RadioButton,
  Checkbox,
  Select,
  Button,
  Banner,
  Box,
  Divider,
} from "@shopify/polaris";
import { FREQUENCY_UNITS, DISCOUNT_TYPES } from "../constants/plan-option";
import {
  type PlanOptionFormData,
  type PlanOptionData,
  type FreebieItem,
  DEFAULT_PLAN_OPTION_FORM,
  toFormData,
  toOptionData,
} from "../types/plan-option";

interface OrderSettings {
  time_to_delivery: { measure: number; unit: string };
  payg_reminder: { measure: number; unit: string };
  reminder_interval: { measure: number; unit: string };
  batch_mode: string;
  batch_time?: string;
  batch_timezone?: string;
}

interface PlanOptionModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (option: PlanOptionData) => void;
  initialData?: PlanOptionData;
  isEditing: boolean;
  orderSettings?: OrderSettings;
}

export function PlanOptionModal({
  open,
  onClose,
  onSave,
  initialData,
  isEditing,
  orderSettings,
}: PlanOptionModalProps) {
  // Form state
  const [formData, setFormData] = useState<PlanOptionFormData>(DEFAULT_PLAN_OPTION_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Reset form when modal opens/closes or initialData changes
  useEffect(() => {
    if (open) {
      if (initialData) {
        setFormData(toFormData(initialData));
      } else {
        setFormData(DEFAULT_PLAN_OPTION_FORM);
      }
      setErrors({});
    }
  }, [open, initialData]);

  // Clear frequency validation error when frequency value/unit changes
  useEffect(() => {
    if (errors.frequency) {
      setErrors(prev => {
        const { frequency, ...rest } = prev;
        return rest;
      });
    }
  }, [formData.planFreqValue, formData.planFreqUnit]);

  // Form field update helper
  const updateField = useCallback(<K extends keyof PlanOptionFormData>(
    field: K,
    value: PlanOptionFormData[K]
  ) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  }, []);

  // Helper: subtract a timing config from a date (shared by timingPreview and validate)
  const subtractTiming = (date: Date, timing: { measure: number; unit: string }): Date => {
    const result = new Date(date);
    const m = timing.measure || 0;
    const u = timing.unit || "days";
    if (u === "minutes" || u === "mins") result.setMinutes(result.getMinutes() - m);
    else if (u === "hours") result.setHours(result.getHours() - m);
    else if (u === "days") result.setDate(result.getDate() - m);
    else if (u === "weeks") result.setDate(result.getDate() - m * 7);
    return result;
  };

  // Validation
  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!formData.title.trim()) {
      newErrors.title = "Title is required";
    }

    if (!formData.subtype_prepaid && !formData.subtype_pay_as_you_go) {
      newErrors.subtype = "At least one payment type must be selected";
    }

    // Validate discount
    if (formData.discountType !== "none") {
      const discountValue = parseFloat(formData.discountValue) || 0;
      if (discountValue < 0) {
        newErrors.discount = "Discount cannot be negative";
      } else if (formData.discountType === "percentage" && discountValue > 100) {
        newErrors.discount = "Percentage discount cannot exceed 100%";
      }
    }

    // Validate freebies (only for fixed duration plans)
    if (formData.plan_type === false && formData.freebies.length > 0) {
      const maxDeliveries = Number(formData.planDuration) || 1;

      // Check if any freebie exceeds plan duration
      const invalidFreebies = formData.freebies.filter(f => f.nthOrder > maxDeliveries);
      if (invalidFreebies.length > 0) {
        newErrors.freebies = `Freebie delivery number cannot exceed plan duration (${maxDeliveries} deliveries)`;
      }

      // Check if any freebie is missing a product
      const freebiesWithoutProduct = formData.freebies.filter(f => !f.productId);
      if (freebiesWithoutProduct.length > 0) {
        newErrors.freebies = newErrors.freebies
          ? `${newErrors.freebies}. Also, all freebies must have a product selected.`
          : "All freebies must have a product selected";
      }
    }

    // Validate: time_to_delivery must be less than plan frequency
    // If TTD >= frequency, the next order placement date falls in the past → overdue burst
    if (orderSettings && (formData.subtype_prepaid || formData.subtype_pay_as_you_go)) {
      const freqVal = Number(formData.planFreqValue) || 1;
      const unit = formData.planFreqUnit;
      const now = new Date();
      const secondDelivery = new Date(now);
      if (unit === "mins" || unit === "minutes") secondDelivery.setMinutes(secondDelivery.getMinutes() + freqVal);
      else if (unit === "days") secondDelivery.setDate(secondDelivery.getDate() + freqVal);
      else if (unit === "weeks") secondDelivery.setDate(secondDelivery.getDate() + freqVal * 7);
      else if (unit === "months") secondDelivery.setMonth(secondDelivery.getMonth() + freqVal);
      const nextOrderDate = subtractTiming(secondDelivery, orderSettings.time_to_delivery);
      if (nextOrderDate <= now) {
        const ttd = orderSettings.time_to_delivery;
        newErrors.frequency = `"Time to delivery" (${ttd.measure} ${ttd.unit}) must be less than the plan frequency (${freqVal} ${unit}). Otherwise orders will be placed in the past.`;
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Handle save
  const handleSave = () => {
    if (!validate()) return;

    const optionData = toOptionData(formData);
    onSave(optionData);
    handleClose();
  };

  // Handle close
  const handleClose = () => {
    setFormData(DEFAULT_PLAN_OPTION_FORM);
    setErrors({});
    onClose();
  };

  // Freebie handlers
  const addFreebie = () => {
    setFormData(prev => ({
      ...prev,
      freebies: [
        ...prev.freebies,
        { nthOrder: 1, productId: "", variantId: "", productTitle: "", productHandle: "" }
      ]
    }));
  };

  const removeFreebie = (index: number) => {
    setFormData(prev => ({
      ...prev,
      freebies: prev.freebies.filter((_, i) => i !== index)
    }));
  };

  const updateFreebie = (index: number, updates: Partial<FreebieItem>) => {
    setFormData(prev => ({
      ...prev,
      freebies: prev.freebies.map((f, i) => i === index ? { ...f, ...updates } : f)
    }));
  };

  // Timing preview computation
  const timingPreview = useMemo(() => {
    if (!orderSettings) return null;
    const freqVal = Number(formData.planFreqValue) || 1;
    const unit = formData.planFreqUnit;
    if (freqVal <= 0) return null;

    const now = new Date();
    const secondDelivery = new Date(now);

    // Calculate 2nd delivery date (same logic as calculateSubscriptionDates)
    if (unit === "mins" || unit === "minutes") {
      secondDelivery.setMinutes(secondDelivery.getMinutes() + freqVal);
    } else if (unit === "days") {
      secondDelivery.setDate(secondDelivery.getDate() + freqVal);
    } else if (unit === "weeks") {
      secondDelivery.setDate(secondDelivery.getDate() + freqVal * 7);
    } else if (unit === "months") {
      secondDelivery.setMonth(secondDelivery.getMonth() + freqVal);
    }

    // Apply batch mode time if applicable
    const applyBatchTime = (date: Date): Date => {
      if (orderSettings.batch_mode !== "batch" || !orderSettings.batch_time) return date;
      const result = new Date(date);
      const [h, m, s] = orderSettings.batch_time.split(":").map(Number);
      result.setHours(h || 0, m || 0, s || 0, 0);
      return result;
    };

    // Prepaid: order placed = deliveryDate - time_to_delivery
    const prepaidOrderDate = applyBatchTime(subtractTiming(secondDelivery, orderSettings.time_to_delivery));

    // PAYG: 1st email reminder = deliveryDate - time_to_delivery - payg_reminder
    const paygFirstReminder = applyBatchTime(subtractTiming(
      subtractTiming(secondDelivery, orderSettings.time_to_delivery),
      orderSettings.payg_reminder
    ));

    const reminderInterval = orderSettings.reminder_interval;

    // Date formatter
    const fmt = (date: Date) => {
      const tz = orderSettings.batch_mode === "batch" && orderSettings.batch_timezone
        ? orderSettings.batch_timezone : undefined;
      return new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        ...(tz ? { timeZone: tz } : {}),
      }).format(date);
    };

    // Time-to-delivery description
    const ttd = orderSettings.time_to_delivery;
    const ttdLabel = `${ttd.measure} ${ttd.unit}`;
    const paygR = orderSettings.payg_reminder;
    const paygLabel = `${paygR.measure} ${paygR.unit}`;

    return {
      secondDelivery: fmt(secondDelivery),
      prepaidOrderDate: fmt(prepaidOrderDate),
      paygFirstReminder: fmt(paygFirstReminder),
      reminderIntervalLabel: `${reminderInterval.measure} ${reminderInterval.unit}`,
      ttdLabel,
      paygLabel,
      batchMode: orderSettings.batch_mode === "batch",
      batchTimezone: orderSettings.batch_timezone || "UTC",
    };
  }, [formData.planFreqValue, formData.planFreqUnit, orderSettings]);

  const selectFreebieProduct = async (index: number) => {
    try {
      const products = await (window as any).shopify?.resourcePicker?.({
        type: "product",
        action: "select",
        multiple: false
      });

      if (products && products.length > 0) {
        const product = products[0];
        const variant = product.variants?.[0] || {};
        const productImage = product.images?.[0]?.originalSrc || product.images?.[0]?.src || null;

        updateFreebie(index, {
          productId: product.id,
          variantId: variant.id,
          productTitle: product.title,
          productHandle: product.handle,
          productImage: productImage,
        });
      }
    } catch (error) {
      console.error("Error selecting freebie product:", error);
    }
  };

  return (
    <>
      <Modal
        open={open}
        onClose={handleClose}
        title={isEditing ? "Edit Plan Option" : "Add a Plan Option"}
        primaryAction={{
          content: isEditing ? "Save Changes" : "Add Option",
          onAction: handleSave,
        }}
        secondaryActions={[
          {
            content: "Cancel",
            onAction: handleClose,
          },
        ]}
      >
        <Modal.Section>
          <BlockStack gap="400">
            {/* Option Title */}
            <TextField
              label="Option Title"
              value={formData.title}
              onChange={v => updateField("title", v)}
              error={errors.title}
              autoComplete="off"
              requiredIndicator
            />

            {/* Plan Duration Type */}
            <BlockStack gap="200">
              <Text as="h3" variant="headingSm">
                Plan Duration Type
              </Text>
              <RadioButton
                label="Fixed Duration (Admin defines duration)"
                helpText="You will specify how many cycles this plan lasts"
                checked={formData.plan_type === false}
                onChange={() => updateField("plan_type", false)}
                id="plan-type-fixed"
              />
              <RadioButton
                label="Customer Choice (Customer picks duration)"
                helpText="Customer selects duration during checkout"
                checked={formData.plan_type === true}
                onChange={() => updateField("plan_type", true)}
                id="plan-type-customer"
              />
            </BlockStack>

            {/* Payment Options */}
            <BlockStack gap="200">
              <Text as="h3" variant="headingSm">
                Payment Options <span style={{ color: "#bf0711" }}>*</span>
              </Text>
              {errors.subtype && (
                <Text as="p" tone="critical" variant="bodySm">
                  {errors.subtype}
                </Text>
              )}
              <Checkbox
                label="Prepaid"
                helpText="Customer pays upfront for all deliveries (current flow)"
                checked={formData.subtype_prepaid}
                onChange={checked => updateField("subtype_prepaid", checked)}
              />
              <Checkbox
                label="Pay as you go"
                helpText="Customer pays per delivery. Payment link sent via email before each order."
                checked={formData.subtype_pay_as_you_go}
                onChange={checked => updateField("subtype_pay_as_you_go", checked)}
              />
              <Text as="p" tone="subdued" variant="bodySm">
                Select both to let customers choose their payment method in the widget
              </Text>
            </BlockStack>

            {/* Tag Label & Color */}
            <TextField
              label="Tag Label"
              value={formData.tagString}
              onChange={v => updateField("tagString", v)}
              autoComplete="off"
              helpText="A label/tag for this plan option (e.g., Best Value, Starter, etc.)"
            />
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <label style={{ minWidth: 80 }}>Tag Color</label>
              <input
                type="color"
                value={formData.tagColor}
                onChange={e => updateField("tagColor", e.target.value)}
                style={{ width: 36, height: 36, border: "none", background: "none", cursor: "pointer" }}
              />
            </div>

            {/* Frequency & Duration */}
            <InlineStack gap="400">
              <TextField
                label="Plan Frequency Value"
                type="number"
                min={1}
                value={formData.planFreqValue}
                onChange={v => updateField("planFreqValue", v)}
                autoComplete="off"
                error={errors.frequency}
              />
              <Select
                label="Unit"
                options={FREQUENCY_UNITS}
                value={formData.planFreqUnit}
                onChange={v => updateField("planFreqUnit", v)}
              />
              {/* Duration only for Fixed Duration plans */}
              {formData.plan_type === false && (
                <TextField
                  label="Plan Duration (cycles)"
                  type="number"
                  min={1}
                  value={formData.planDuration}
                  onChange={v => updateField("planDuration", v)}
                  autoComplete="off"
                />
              )}
            </InlineStack>

            {/* Delivery Timing Preview */}
            {timingPreview && (formData.subtype_prepaid || formData.subtype_pay_as_you_go) && (
              <Box padding="300" background="bg-surface-secondary" borderRadius="200">
                <BlockStack gap="200">
                  <Text as="h3" variant="headingSm">
                    Delivery Timing Preview
                  </Text>
                  <Text variant="bodySm" tone="subdued">
                    If a customer orders now, 2nd delivery is scheduled for:
                  </Text>
                  <Text variant="bodyMd" fontWeight="semibold">
                    {timingPreview.secondDelivery}
                  </Text>

                  <Divider />

                  {formData.subtype_prepaid && (
                    <BlockStack gap="100">
                      <Text variant="bodySm" fontWeight="semibold">Prepaid</Text>
                      <Text variant="bodySm">
                        Order will be placed on <strong>{timingPreview.prepaidOrderDate}</strong> ({timingPreview.ttdLabel} before delivery)
                      </Text>
                    </BlockStack>
                  )}

                  {formData.subtype_pay_as_you_go && (
                    <BlockStack gap="100">
                      <Text variant="bodySm" fontWeight="semibold">Pay as you go</Text>
                      <Text variant="bodySm">
                        1st email reminder on <strong>{timingPreview.paygFirstReminder}</strong> ({timingPreview.ttdLabel} + {timingPreview.paygLabel} before delivery)
                      </Text>
                      <Text variant="bodySm" tone="subdued">
                        Follow-up reminders every {timingPreview.reminderIntervalLabel} after
                      </Text>
                    </BlockStack>
                  )}

                  {timingPreview.batchMode && (
                    <Text variant="bodySm" tone="subdued">
                      Batch mode: orders processed at configured time ({timingPreview.batchTimezone})
                    </Text>
                  )}
                </BlockStack>
              </Box>
            )}

            {/* Discount */}
            <InlineStack gap="400">
              <Select
                label="Discount Type"
                options={DISCOUNT_TYPES}
                value={formData.discountType}
                onChange={v => updateField("discountType", v)}
              />
              {formData.discountType !== "none" && (
                <TextField
                  label={formData.discountType === "percentage" ? "Discount (%)" : "Discount Amount"}
                  type="number"
                  min={0}
                  max={formData.discountType === "percentage" ? 100 : undefined}
                  value={formData.discountValue}
                  onChange={v => updateField("discountValue", v)}
                  autoComplete="off"
                  error={errors.discount}
                />
              )}
            </InlineStack>

            {/* Freebies - only for Fixed Duration plans */}
            {formData.plan_type === false && (
              <>
                <Text as="h3" variant="headingSm" tone="subdued">
                  Freebies (Nth order gifts)
                </Text>
                {errors.freebies && (
                  <Banner tone="critical">
                    <Text variant="bodySm">{errors.freebies}</Text>
                  </Banner>
                )}
                <BlockStack gap="200">
                  {formData.freebies.map((freebie, i) => (
                    <InlineStack key={i} gap="200" blockAlign="center">
                      <TextField
                        label={`Delivery # (1-${Number(formData.planDuration) || 1})`}
                        type="number"
                        min={1}
                        max={Number(formData.planDuration) || 1}
                        value={String(freebie.nthOrder || "")}
                        onChange={v => updateFreebie(i, { nthOrder: Number(v) })}
                        error={freebie.nthOrder > (Number(formData.planDuration) || 1) ? "Exceeds max" : undefined}
                      />
                      <div style={{ minWidth: 160 }}>
                        {freebie.productImage && (
                          <img
                            src={freebie.productImage}
                            alt={freebie.productTitle || "Product"}
                            style={{
                              width: 40,
                              height: 40,
                              objectFit: "cover",
                              borderRadius: 4,
                              marginBottom: 4
                            }}
                          />
                        )}
                        {freebie.productTitle ? (
                          <Text variant="bodySm">{freebie.productTitle}</Text>
                        ) : (
                          <Text tone="subdued">No product selected</Text>
                        )}
                        <Button
                          variant="plain"
                          tone="primary"
                          onClick={() => selectFreebieProduct(i)}
                        >
                          {freebie.productTitle ? "Change" : "Select Product"}
                        </Button>
                      </div>
                      <Button
                        tone="critical"
                        variant="plain"
                        onClick={() => removeFreebie(i)}
                      >
                        Remove
                      </Button>
                    </InlineStack>
                  ))}
                  <Button variant="plain" tone="primary" onClick={addFreebie}>
                    Add Freebie
                  </Button>
                </BlockStack>
              </>
            )}

            {/* Customer Choice: Min/Max deliveries */}
            {formData.plan_type === true && (
              <>
                <InlineStack gap="300">
                  <TextField
                    label="Min deliveries"
                    type="number"
                    min={1}
                    value={formData.minDeliveries}
                    onChange={v => updateField("minDeliveries", v)}
                    autoComplete="off"
                  />
                  <TextField
                    label="Max deliveries"
                    type="number"
                    min={1}
                    value={formData.maxDeliveries}
                    onChange={v => updateField("maxDeliveries", v)}
                    autoComplete="off"
                  />
                </InlineStack>
                <Banner tone="info">
                  <Text variant="bodySm">
                    <strong>Customer Choice Plan:</strong> Customers will choose their delivery count between {formData.minDeliveries} and {formData.maxDeliveries} during checkout. Freebies are not available for customer choice plans.
                  </Text>
                </Banner>
              </>
            )}

          </BlockStack>
        </Modal.Section>
      </Modal>

    </>
  );
}
