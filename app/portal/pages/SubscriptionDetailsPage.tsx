import { useTemplate } from "~/portal/context/PortalContext";
import ModernDetails from "~/portal/templates/modern/ModernDetails";

interface Props {
  subscriptionId: string;
  subscriptionType: string;
  onBack: () => void;
}

export default function SubscriptionDetailsPage({ subscriptionId, subscriptionType, onBack }: Props) {
  const { key } = useTemplate();

  if (key === "modern") return <ModernDetails subscriptionId={subscriptionId} subscriptionType={subscriptionType} onBack={onBack} />;

  // Fallback to modern
  return <ModernDetails subscriptionId={subscriptionId} subscriptionType={subscriptionType} onBack={onBack} />;
}
