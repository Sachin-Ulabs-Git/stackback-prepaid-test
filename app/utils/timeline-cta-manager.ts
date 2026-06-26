/**
 * Timeline CTA Manager
 *
 * Centralizes all CTA (Call To Action) logic for the timeline order route.
 * Determines which buttons to show based on subscription state, payment method,
 * and edit state.
 */

// ============================================================================
// TYPES
// ============================================================================

export type CTAAction =
  | 'sendPaymentEmail'
  | 'pushToShopify'
  | 'generateCheckoutLink'
  | 'processRefund'
  | 'saveChanges'
  | 'resendCheckoutEmail'
  | 'discardChanges';

export interface CTAConfig {
  action: CTAAction;
  label: string;
  helpText: string;
  variant: 'primary' | 'secondary' | 'plain';
  disabled: boolean;
  disabledReason?: string;
  requiresModal?: boolean;
}

export interface CTAState {
  primary: CTAConfig | null;
  secondary: CTAConfig[];
  editing: {
    canEditProducts: boolean;
    canAddProducts: boolean;
    canAddFreebies: boolean;
    disabledReason?: string;
  };
}

// Input state from timeline entry
export interface TimelineEntryState {
  status: number; // 0 = pending, 1 = completed
  paymentMethod: 'prepaid' | 'pay_as_you_go';
  hasLatestPaymentLink: boolean;
  hasPendingUpdate: boolean;
  isBundle: boolean;
  firstPayment: boolean; // PAYG: customer has paid for this delivery
}

// Current edit state from UI
export interface EditState {
  hasChanges: boolean;
  totalCharge: number; // positive = charge, negative = refund, 0 = no charge
  hasUnpaidPriorDelivery: boolean;
  currency?: string;
}

// ============================================================================
// MAIN FUNCTION
// ============================================================================

/**
 * Get CTA configuration based on timeline entry and edit state
 */
export function getTimelineCTAs(
  entry: TimelineEntryState,
  edits: EditState
): CTAState {
  const isCompleted = entry.status === 1;
  const isPayg = entry.paymentMethod === 'pay_as_you_go';
  const editingDisabled = isCompleted || edits.hasUnpaidPriorDelivery;
  const currency = edits.currency || 'USD';

  // ========================================
  // COMPLETED STATE - Everything disabled
  // ========================================
  if (isCompleted) {
    return {
      primary: {
        action: isPayg ? 'sendPaymentEmail' : 'pushToShopify',
        label: 'Order Completed',
        helpText: 'This delivery has been processed',
        variant: 'primary',
        disabled: true,
        disabledReason: 'Delivery already completed',
      },
      secondary: [],
      editing: {
        canEditProducts: false,
        canAddProducts: false,
        canAddFreebies: false,
        disabledReason: 'Cannot edit completed delivery',
      },
    };
  }

  // ========================================
  // HAS UNSAVED CHANGES - Show save/generate/refund
  // ========================================
  if (edits.hasChanges) {
    let primary: CTAConfig;

    if (edits.totalCharge > 0) {
      primary = {
        action: 'generateCheckoutLink',
        label: 'Generate Checkout Link',
        helpText: `Customer owes ${edits.currency}${edits.totalCharge.toFixed(2)}`,
        variant: 'primary',
        disabled: false,
      };
    } else if (edits.totalCharge < 0) {
      primary = {
        action: 'processRefund',
        label: 'Process Refund',
        helpText: `Refund ${edits.currency}${Math.abs(edits.totalCharge).toFixed(2)}`,
        variant: 'primary',
        disabled: false,
      };
    } else {
      primary = {
        action: 'saveChanges',
        label: 'Save Changes',
        helpText: 'No payment adjustment needed',
        variant: 'primary',
        disabled: false,
      };
    }

    return {
      primary,
      secondary: [
        {
          action: 'discardChanges',
          label: 'Discard changes',
          helpText: 'Reset to saved state',
          variant: 'plain',
          disabled: false,
        },
      ],
      editing: {
        canEditProducts: !editingDisabled,
        canAddProducts: !editingDisabled,
        canAddFreebies: !editingDisabled,
        disabledReason: editingDisabled
          ? (edits.hasUnpaidPriorDelivery ? 'Pay prior delivery first' : 'Cannot edit completed delivery')
          : undefined,
      },
    };
  }

  // ========================================
  // NO CHANGES - Show payment/order buttons
  // ========================================

  // Pending edit awaiting customer payment (any payment method — check first)
  if (entry.hasPendingUpdate && entry.hasLatestPaymentLink) {
    return {
      primary: {
        action: 'resendCheckoutEmail',
        label: 'Send Checkout Email',
        helpText: 'Checkout link generated. Send reminder to customer.',
        variant: 'primary',
        disabled: false,
      },
      secondary: [],
      editing: {
        canEditProducts: true,
        canAddProducts: true,
        canAddFreebies: true,
      },
    };
  }

  // PAYG: Already paid, no pending edit — Push to Shopify
  if (isPayg && entry.firstPayment) {
    return {
      primary: {
        action: 'pushToShopify',
        label: 'Push to Shopify',
        helpText: 'Creates order immediately in Shopify',
        variant: 'primary',
        disabled: false,
        requiresModal: true,
      },
      secondary: [],
      editing: {
        canEditProducts: !editingDisabled,
        canAddProducts: !editingDisabled,
        canAddFreebies: !editingDisabled,
        disabledReason: edits.hasUnpaidPriorDelivery ? 'Pay prior delivery first' : undefined,
      },
    };
  }

  // PAYG: Not paid — Send Payment Email
  if (isPayg) {
    return {
      primary: {
        action: 'sendPaymentEmail',
        label: 'Send Payment Email',
        helpText: 'Sends payment link email to customer',
        variant: 'primary',
        disabled: !entry.hasLatestPaymentLink,
        disabledReason: !entry.hasLatestPaymentLink ? 'Payment link not generated' : undefined,
      },
      secondary: [],
      editing: {
        canEditProducts: !editingDisabled,
        canAddProducts: !editingDisabled,
        canAddFreebies: !editingDisabled,
        disabledReason: edits.hasUnpaidPriorDelivery ? 'Pay prior delivery first' : undefined,
      },
    };
  }

  // Prepaid default: Push to Shopify
  return {
    primary: {
      action: 'pushToShopify',
      label: 'Push to Shopify',
      helpText: 'Creates order immediately in Shopify',
      variant: 'primary',
      disabled: false,
      requiresModal: true,
    },
    secondary: [],
    editing: {
      canEditProducts: true,
      canAddProducts: true,
      canAddFreebies: true,
    },
  };
}
