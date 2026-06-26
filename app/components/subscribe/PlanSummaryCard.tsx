import React from "react";
import {
  Card,
  BlockStack,
  InlineStack,
  Text,
  Box,
  Banner,
  Icon,
} from "@shopify/polaris";
import { GiftCardIcon } from "@shopify/polaris-icons";

interface PlanSummaryCardProps {
  title: string;
  productsCount: number;
  variantsCount: number;
  options: any[];
}

export const PlanSummaryCard = React.memo(({
  title,
  productsCount,
  variantsCount,
  options,
}: PlanSummaryCardProps) => {
  return (
    <Card roundedAbove="sm">
      <BlockStack gap="400">
        {/* PLAN NAME */}
        <Text as="h2" variant="headingMd" fontWeight="bold">
          {title || "Subscription Plan"}
        </Text>
        {/* COUNTS */}
        <Text variant="bodyMd" color="subdued" as="div" style={{ marginBottom: 12 }}>
          {productsCount} Product{productsCount === 1 ? "" : "s"} Selected<br />
          {variantsCount} Variant{variantsCount === 1 ? "" : "s"} Selected<br />
          {options.length} Frequency Plan{options.length === 1 ? "" : "s"} Selected
        </Text>
        {/* PLAN DETAILS */}
        <Text as="h3" variant="headingSm" fontWeight="semibold" style={{ marginBottom: 4 }}>
          Plan and Length Details
        </Text>
        <BlockStack gap="200">
          {options.length === 0 ? (
            <Text color="subdued">No frequency plans defined.</Text>
          ) : (
            options.map((opt, idx) => {
              const nthFreebie = (opt.freebies && opt.freebies[0]?.nthOrder) || null;
              const freq = opt.planFreq ? `Every ${opt.planFreq.value} ${opt.planFreq.unit.replace(/s$/, '')}${opt.planFreq.value > 1 ? 's' : ''}` : '';
              const dur = (opt.plan_type === false && opt.planDuration)
                ? `- For ${opt.planDuration} deliver${opt.planDuration === 1 ? 'y' : 'ies'}`
                : opt.plan_type === true ? "- Customer selects duration" : "";
              return (
                <InlineStack key={idx} gap="200" blockAlign="center">
                  <Text variant="bodyMd">
                    {freq} {dur}
                    {nthFreebie ? (
                      <span style={{ marginLeft: 8, color: "#c87619", display: "inline-flex", alignItems: "center" }}>
                        <Icon source={GiftCardIcon} tone="base" style={{ marginRight: 2, verticalAlign: 'middle' }} />
                        on {nthFreebie}{nthFreebie === 1 ? "st" : nthFreebie === 2 ? "nd" : nthFreebie === 3 ? "rd" : "th"} order
                      </span>
                    ) : null}
                  </Text>
                </InlineStack>
              );
            })
          )}
        </BlockStack>

        {/* SHIPPING DETAILS */}
        <Text as="h3" variant="headingSm" fontWeight="semibold" style={{ marginBottom: 4 }}>
          Shipping Configuration
        </Text>
        <BlockStack gap="200">
          <BlockStack gap="100">
            <Text variant="bodyMd" color="subdued">
              Synced from Shopify delivery profiles
            </Text>
          </BlockStack>
        </BlockStack>
      </BlockStack>
    </Card>
  );
});

PlanSummaryCard.displayName = "PlanSummaryCard";
