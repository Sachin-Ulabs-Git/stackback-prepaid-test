// app/routes/api.upload-image.tsx
// Global API endpoint for image uploads to Shopify

import { json, type ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { uploadImageToShopify } from "../utils/image-upload.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  // Authenticate the request
  const { admin, session } = await authenticate.admin(request);

  if (!session?.shop) {
    return json(
      { success: false, error: "Not authenticated" },
      { status: 401 }
    );
  }

  try {
    // Parse multipart form data
    const formData = await request.formData();
    const imageFile = formData.get("image") as File;
    const filename = formData.get("filename") as string;
    const mimeType = formData.get("mimeType") as string;
    const resource = formData.get("resource") as "IMAGE" | "PRODUCT_IMAGE" | "VIDEO" | "MODEL_3D" | undefined;
    const alt = formData.get("alt") as string | undefined;

    // Validate input
    if (!imageFile) {
      return json(
        { success: false, error: "No image file provided" },
        { status: 400 }
      );
    }

    if (!filename || !mimeType) {
      return json(
        { success: false, error: "Missing filename or mimeType" },
        { status: 400 }
      );
    }

    // Validate file size (20MB limit)
    const MAX_FILE_SIZE = 20 * 1024 * 1024; // 20MB
    if (imageFile.size > MAX_FILE_SIZE) {
      return json(
        { success: false, error: "File size exceeds 20MB limit" },
        { status: 400 }
      );
    }

    // Validate MIME type
    const allowedMimeTypes = ["image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp", "image/svg+xml"];
    if (!allowedMimeTypes.includes(mimeType.toLowerCase())) {
      return json(
        { success: false, error: "Unsupported image format" },
        { status: 400 }
      );
    }

    console.log(`📤 [IMAGE UPLOAD] Starting upload for ${filename} (${(imageFile.size / 1024).toFixed(2)} KB)`);

    // Convert File to Buffer for server-side processing
    const arrayBuffer = await imageFile.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Upload to Shopify using the utility function
    const result = await uploadImageToShopify(
      admin,
      buffer,
      filename,
      mimeType,
      {
        resource: resource || "IMAGE",
        alt: alt || filename,
      }
    );

    if (result.success) {
      console.log(`✅ [IMAGE UPLOAD] Successfully uploaded: ${result.url}`);
      console.log(`✅ [IMAGE UPLOAD] File GID: ${result.fileId}`);
      return json({
        success: true,
        url: result.url,
        fileId: result.fileId,
        width: result.width,
        height: result.height,
      });
    } else {
      console.error(`❌ [IMAGE UPLOAD] Failed: ${result.error}`);
      return json(
        { success: false, error: result.error },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error("❌ [IMAGE UPLOAD] Unexpected error:", error);
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : "Upload failed",
      },
      { status: 500 }
    );
  }
};

// Prevent GET requests
export const loader = () => {
  return json(
    { error: "Method not allowed. Use POST to upload images." },
    { status: 405 }
  );
};
