import { useCallback, useState } from "react";
import {
  BlockStack,
  Box,
  Button,
  FormLayout,
  Icon,
  InlineStack,
  Modal,
  Tag,
  Text,
  TextField,
} from "@shopify/polaris";
import { DragHandleIcon } from "@shopify/polaris-icons";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

import type { StaticRate, CountryWithProvinces } from "./shipping-types";
import { RateConditionsEditor, summariseConditions } from "./RateConditionsEditor";

// Re-export so existing imports from this file keep working.
export type { StaticRate, CountryWithProvinces };

interface StaticRatesSectionProps {
  rates: StaticRate[];
  currency: string;
  countries: CountryWithProvinces[];
  onChange: (next: StaticRate[]) => void;
}

function newRateId(): string {
  // Prefer crypto.randomUUID when available, fall back to a time-based id.
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `rate_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// Sortable row — renders one rate with drag handle + edit/delete actions.
function SortableRateRow({
  rate,
  index,
  currency,
  onEdit,
  onDelete,
}: {
  rate: StaticRate;
  index: number;
  currency: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: rate.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div ref={setNodeRef} style={style}>
      <Box
        padding="300"
        background="bg-surface-secondary"
        borderRadius="200"
        borderColor="border"
        borderWidth="025"
      >
        <InlineStack align="space-between" blockAlign="center" gap="300">
          <InlineStack gap="300" blockAlign="center">
            <div
              {...attributes}
              {...listeners}
              style={{ cursor: "grab", display: "flex", alignItems: "center" }}
              aria-label="Drag to reorder"
            >
              <Icon source={DragHandleIcon} tone="subdued" />
            </div>
            <BlockStack gap="100">
              <InlineStack gap="200" blockAlign="center">
                <Tag>{index + 1}</Tag>
                <Text as="p" variant="bodyMd" fontWeight="semibold">
                  {rate.name || "Untitled rate"}
                </Text>
              </InlineStack>
              <Text as="p" variant="bodySm" tone="subdued">
                {summariseConditions(rate.conditions)}
              </Text>
            </BlockStack>
          </InlineStack>
          <InlineStack gap="200" blockAlign="center">
            <Text as="p" variant="bodyMd" fontWeight="semibold">
              {rate.price} {currency}
            </Text>
            <Button onClick={onEdit} variant="plain">Edit</Button>
            <Button onClick={onDelete} variant="plain" tone="critical">Delete</Button>
          </InlineStack>
        </InlineStack>
      </Box>
    </div>
  );
}

export function StaticRatesSection({ rates, currency, countries, onChange }: StaticRatesSectionProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Modal draft state — name + price are rate-specific; conditions live in the shared
  // RateConditionsEditor (seeded from `draftConditions`, re-keyed per open via openNonce).
  const [name, setName] = useState("");
  const [priceText, setPriceText] = useState("");
  const [draftConditions, setDraftConditions] = useState<StaticRate["conditions"]>({});
  const [openNonce, setOpenNonce] = useState(0);

  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const openForAdd = useCallback(() => {
    setEditingId(null);
    setName("");
    setPriceText("");
    setDraftConditions({});
    setOpenNonce((n) => n + 1);
    setModalOpen(true);
  }, []);

  const openForEdit = useCallback((rate: StaticRate) => {
    setEditingId(rate.id);
    setName(rate.name);
    setPriceText(rate.price.toString());
    setDraftConditions(rate.conditions ?? {});
    setOpenNonce((n) => n + 1);
    setModalOpen(true);
  }, []);

  const closeModal = useCallback(() => setModalOpen(false), []);

  const commit = useCallback(() => {
    const price = Number(priceText);
    const safePrice = Number.isFinite(price) ? price : 0;
    const conditions = draftConditions ?? {};

    if (editingId) {
      const next = rates.map((r) =>
        r.id === editingId ? { ...r, name, price: safePrice, conditions } : r,
      );
      onChange(next);
    } else {
      const nextRate: StaticRate = { id: newRateId(), name, price: safePrice, conditions };
      onChange([...rates, nextRate]);
    }
    setModalOpen(false);
  }, [editingId, name, priceText, draftConditions, rates, onChange]);

  const deleteRate = useCallback(
    (id: string) => {
      onChange(rates.filter((r) => r.id !== id));
    },
    [rates, onChange],
  );

  const handleDragEnd = useCallback(
    (event: any) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      const oldIndex = rates.findIndex((r) => r.id === active.id);
      const newIndex = rates.findIndex((r) => r.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return;
      onChange(arrayMove(rates, oldIndex, newIndex));
    },
    [rates, onChange],
  );

  return (
    <BlockStack gap="300">
      <InlineStack align="space-between" blockAlign="center">
        <BlockStack gap="100">
          <Text as="h2" variant="headingMd">Static rates</Text>
          <Text as="p" variant="bodySm" tone="subdued">
            Rates evaluate top-to-bottom — the first match wins.
          </Text>
        </BlockStack>
        <Button onClick={openForAdd} variant="primary">Add rate</Button>
      </InlineStack>

      {rates.length === 0 ? (
        <Box padding="400" background="bg-surface-secondary" borderRadius="300">
          <Text as="p" variant="bodySm" tone="subdued">
            No static rates yet. Click Add rate to create one.
          </Text>
        </Box>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={rates.map((r) => r.id)} strategy={verticalListSortingStrategy}>
            <BlockStack gap="200">
              {rates.map((rate, idx) => (
                <SortableRateRow
                  key={rate.id}
                  rate={rate}
                  index={idx}
                  currency={currency}
                  onEdit={() => openForEdit(rate)}
                  onDelete={() => deleteRate(rate.id)}
                />
              ))}
            </BlockStack>
          </SortableContext>
        </DndContext>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editingId ? "Edit rate" : "Add rate"}
        primaryAction={{ content: "Save", onAction: commit }}
        secondaryActions={[{ content: "Cancel", onAction: closeModal }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField
              label="Name"
              value={name}
              onChange={setName}
              autoComplete="off"
              placeholder="Standard US"
            />
            <TextField
              label={`Price per delivery (${currency})`}
              value={priceText}
              onChange={setPriceText}
              type="number"
              autoComplete="off"
            />
          </FormLayout>

          <Box paddingBlockStart="400">
            <RateConditionsEditor
              key={`${editingId ?? "new"}-${openNonce}`}
              value={draftConditions}
              onChange={setDraftConditions}
              countries={countries}
            />
          </Box>
        </Modal.Section>
      </Modal>
    </BlockStack>
  );
}
