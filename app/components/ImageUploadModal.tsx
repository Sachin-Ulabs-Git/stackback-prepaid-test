// app/components/ImageUploadModal.tsx
// Reusable image upload modal component

import { Modal, DropZone, Banner, Text, InlineStack, BlockStack, Button, ProgressBar } from "@shopify/polaris";
import { useState, useCallback } from "react";
import { useFetcher } from "@remix-run/react";

export interface ImageUploadResult {
  url: string;
  fileId?: string; // MediaImage GID for metaobject file_reference fields
}

interface ImageUploadModalProps {
  open: boolean;
  onClose: () => void;
  onImageUploaded: (result: ImageUploadResult) => void;
  title?: string;
  uploadEndpoint?: string; // Route that handles the upload
}

export function ImageUploadModal({
  open,
  onClose,
  onImageUploaded,
  title = "Upload Image",
  uploadEndpoint = "/api/upload-image",
}: ImageUploadModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fetcher = useFetcher();

  const handleDrop = useCallback(
    (_dropFiles: File[], acceptedFiles: File[], _rejectedFiles: File[]) => {
      setFile(acceptedFiles[0]);
      setError(null);
    },
    []
  );

  const handleUpload = async () => {
    if (!file) {
      setError("Please select a file first");
      return;
    }

    setUploading(true);
    setError(null);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      formData.append("image", file);
      formData.append("filename", file.name);
      formData.append("mimeType", file.type);

      // Simulate progress for better UX
      const progressInterval = setInterval(() => {
        setUploadProgress((prev) => Math.min(prev + 10, 90));
      }, 200);

      const response = await fetch(uploadEndpoint, {
        method: "POST",
        body: formData,
      });

      clearInterval(progressInterval);
      setUploadProgress(100);

      if (!response.ok) {
        throw new Error("Upload failed");
      }

      const result = await response.json();

      if (result.success && result.url) {
        onImageUploaded({
          url: result.url,
          fileId: result.fileId, // MediaImage GID for metaobject fields
        });
        handleClose();
      } else {
        throw new Error(result.error || "Upload failed");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
      setUploadProgress(0);
    } finally {
      setUploading(false);
    }
  };

  const handleClose = () => {
    setFile(null);
    setError(null);
    setUploadProgress(0);
    onClose();
  };

  const fileUpload = !file && (
    <DropZone.FileUpload actionHint="Accepts images (PNG, JPG, GIF, WebP)" />
  );

  const uploadedFiles = file && (
    <InlineStack gap="400" blockAlign="center">
      <div style={{ width: "60px", height: "60px", overflow: "hidden", borderRadius: "8px" }}>
        <img
          src={URL.createObjectURL(file)}
          alt="Preview"
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </div>
      <BlockStack gap="100">
        <Text as="p" variant="bodyMd" fontWeight="semibold">
          {file.name}
        </Text>
        <Text as="p" variant="bodySm" tone="subdued">
          {(file.size / 1024).toFixed(2)} KB
        </Text>
      </BlockStack>
    </InlineStack>
  );

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      primaryAction={{
        content: "Upload",
        onAction: handleUpload,
        loading: uploading,
        disabled: !file || uploading,
      }}
      secondaryActions={[
        {
          content: "Cancel",
          onAction: handleClose,
          disabled: uploading,
        },
      ]}
    >
      <Modal.Section>
        <BlockStack gap="400">
          {error && (
            <Banner tone="critical" onDismiss={() => setError(null)}>
              {error}
            </Banner>
          )}

          <DropZone
            accept="image/*"
            type="image"
            onDrop={handleDrop}
            disabled={uploading}
            allowMultiple={false}
          >
            {uploadedFiles}
            {fileUpload}
          </DropZone>

          {uploading && (
            <BlockStack gap="200">
              <Text as="p" variant="bodySm">
                Uploading to Shopify...
              </Text>
              <ProgressBar progress={uploadProgress} size="small" />
            </BlockStack>
          )}

          <Text as="p" variant="bodySm" tone="subdued">
            Supported formats: PNG, JPG, GIF, WebP (max 20MB)
          </Text>
        </BlockStack>
      </Modal.Section>
    </Modal>
  );
}
