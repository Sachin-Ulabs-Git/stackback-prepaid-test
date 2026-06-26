import { useTemplate } from "~/portal/context/PortalContext";
import ModernOrderDetails from "~/portal/templates/modern/ModernOrderDetails";

interface Props {
  orderId: string;
  onBack: () => void;
}

export default function OrderDetailsPage({ orderId, onBack }: Props) {
  const { key } = useTemplate();

  if (key === "modern") return <ModernOrderDetails orderId={orderId} onBack={onBack} />;

  // Fallback to modern
  return <ModernOrderDetails orderId={orderId} onBack={onBack} />;
}
