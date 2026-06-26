import { useTemplate } from "~/portal/context/PortalContext";
import ModernDashboard from "~/portal/templates/modern/ModernDashboard";

interface Props {
  onViewDetails: (id: string, type: string) => void;
}

export default function SubscriptionListPage({ onViewDetails }: Props) {
  const { key } = useTemplate();

  if (key === "modern") return <ModernDashboard onViewDetails={onViewDetails} />;

  // Fallback to modern
  return <ModernDashboard onViewDetails={onViewDetails} />;
}
