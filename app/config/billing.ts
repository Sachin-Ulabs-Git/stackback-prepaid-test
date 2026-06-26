// Billing Configuration for Subscription App
import { BillingInterval } from "@shopify/shopify-app-remix/server";

// ========== BILLING TEST MODE ==========
// Set to true for UAT/testing (test charges), false for production (real charges)
// Toggle this when deploying to real stores
// Note: Guard against client-side where process is undefined
export const BILLING_TEST_MODE = typeof process !== 'undefined' && process.env?.SHOPIFY_BILLING_TEST === 'true';

// ========== FREE TRIAL ==========
// Number of days for free trial (set to 0 to disable)
export const FREE_TRIAL_DAYS = 7;

export interface PricingTier {
  name: string;
  limit: number;
  price: number;
  overageRate: number;
  cappedAmount: number; // Max overage charge per billing period
  description: string;
}

// Shopify Remix Billing Plans Configuration
export const BILLING_PLANS = {
  STARTER: "Starter Plan",
  GROWTH: "Growth Plan", 
  PROFESSIONAL: "Professional Plan",
  ENTERPRISE: "Enterprise Plan"
};

// Plan definitions for billing.require() - amounts in DOLLARS (not cents)
export const MONTHLY_STARTER_PLAN = {
  id: "starter-plan",
  amount: 100, // $100.00 
  currencyCode: "USD",
  interval: BillingInterval.Every30Days,
};

export const MONTHLY_GROWTH_PLAN = {
  id: "growth-plan", 
  amount: 250, // $250.00
  currencyCode: "USD", 
  interval: BillingInterval.Every30Days,
};

export const MONTHLY_PROFESSIONAL_PLAN = {
  id: "professional-plan",
  amount: 400, // $400.00
  currencyCode: "USD",
  interval: BillingInterval.Every30Days,
};

export const MONTHLY_ENTERPRISE_PLAN = {
  id: "enterprise-plan",
  amount: 650, // $650.00
  currencyCode: "USD",
  interval: BillingInterval.Every30Days,
};

// Map tier keys to billing plans
export const TIER_TO_PLAN = {
  STARTER: MONTHLY_STARTER_PLAN,
  GROWTH: MONTHLY_GROWTH_PLAN,
  PROFESSIONAL: MONTHLY_PROFESSIONAL_PLAN,
  ENTERPRISE: MONTHLY_ENTERPRISE_PLAN,
};

// All plans array for billing.require()
export const ALL_PLANS = [
  MONTHLY_STARTER_PLAN,
  MONTHLY_GROWTH_PLAN,
  MONTHLY_PROFESSIONAL_PLAN,
  MONTHLY_ENTERPRISE_PLAN,
];

export const PRICING_TIERS: Record<string, PricingTier> = {
  NO_PLAN: {
    name: 'No Plan',
    limit: 0,
    price: 0,
    overageRate: 0,
    cappedAmount: 0,
    description: 'No active subscription'
  },
  FREE_PILOT: {
    name: 'Free Pilot',
    limit: Infinity,
    price: 0,
    overageRate: 0,
    cappedAmount: 0,
    description: 'All features included — no per-subscription surcharges during the pilot.'
  },
  DEVELOPMENT: {
    name: 'Development',
    limit: Infinity,
    price: 0,
    overageRate: 0,
    cappedAmount: 0,
    description: 'Free for development stores'
  },
  STARTER: {
    name: 'Starter',
    limit: 10,
    price: 100,
    overageRate: 8,
    cappedAmount: 500, // Max $500 overage per month
    description: '10 subscriptions/month, then $8 per additional subscription'
  },
  GROWTH: {
    name: 'Growth',
    limit: 40,
    price: 250,
    overageRate: 6,
    cappedAmount: 750, // Max $750 overage per month
    description: '40 subscriptions/month, then $6 per additional subscription'
  },
  PROFESSIONAL: {
    name: 'Professional',
    limit: 150,
    price: 400,
    overageRate: 5,
    cappedAmount: 1000, // Max $1000 overage per month
    description: '150 subscriptions/month, then $5 per additional subscription'
  },
  ENTERPRISE: {
    name: 'Enterprise',
    limit: 250,
    price: 650,
    overageRate: 5,
    cappedAmount: 1500, // Max $1500 overage per month
    description: '250 subscriptions/month, then $5 per additional subscription'
  }
};

export const TIER_ORDER = ['STARTER', 'GROWTH', 'PROFESSIONAL', 'ENTERPRISE'];

export function getNextTier(currentTierKey: string): PricingTier | null {
  const currentIndex = TIER_ORDER.indexOf(currentTierKey);
  if (currentIndex === -1 || currentIndex === TIER_ORDER.length - 1) {
    return null; // No next tier
  }
  return PRICING_TIERS[TIER_ORDER[currentIndex + 1]];
}

export function getSuggestedTier(subscriptionCount: number): string {
  for (const tierKey of TIER_ORDER) {
    const tier = PRICING_TIERS[tierKey];
    if (subscriptionCount <= tier.limit) {
      return tierKey;
    }
  }
  return 'ENTERPRISE'; // Default to highest tier
}

export function calculateBilling(subscriptionCount: number, tierKey: string): {
  baseCharge: number;
  overageCount: number;
  overageCharge: number;
  totalCharge: number;
} {
  const tier = PRICING_TIERS[tierKey];
  
  if (tierKey === 'DEVELOPMENT') {
    return {
      baseCharge: 0,
      overageCount: 0,
      overageCharge: 0,
      totalCharge: 0
    };
  }

  const overageCount = Math.max(0, subscriptionCount - tier.limit);
  const overageCharge = overageCount * tier.overageRate;
  const totalCharge = tier.price + overageCharge;

  return {
    baseCharge: tier.price,
    overageCount,
    overageCharge,
    totalCharge
  };
}