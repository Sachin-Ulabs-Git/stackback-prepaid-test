// app/utils/image-upload.server.ts
// Server-side utilities for Shopify image uploads using staged uploads

import type { AdminApiContext } from "@shopify/shopify-app-remix/server";

/**
 * Step 1: Create staged upload target
 * Returns temporary upload URL and parameters
 */
export async function createStagedUploadTarget(
  admin: AdminApiContext,
  filename: string,
  mimeType: string,
  resource: "IMAGE" | "PRODUCT_IMAGE" | "VIDEO" | "MODEL_3D" = "IMAGE"
) {
  const mutation = `
    mutation stagedUploadsCreate($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets {
          url
          resourceUrl
          parameters {
            name
            value
          }
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const response = await admin.graphql(mutation, {
    variables: {
      input: [
        {
          filename,
          mimeType,
          resource,
          httpMethod: "POST",
        },
      ],
    },
  });

  const data = await response.json();

  if (data.data?.stagedUploadsCreate?.userErrors?.length > 0) {
    throw new Error(
      `Staged upload creation failed: ${data.data.stagedUploadsCreate.userErrors[0].message}`
    );
  }

  const stagedTarget = data.data?.stagedUploadsCreate?.stagedTargets?.[0];

  if (!stagedTarget) {
    throw new Error("Failed to create staged upload target");
  }

  return stagedTarget;
}

/**
 * Step 2: Upload file to staged URL
 * This is done client-side or server-side using FormData
 */
export async function uploadFileToStaged(
  stagedUrl: string,
  parameters: Array<{ name: string; value: string }>,
  file: File | Buffer,
  filename: string
) {
  const formData = new FormData();

  // Add all staged upload parameters
  parameters.forEach((param) => {
    formData.append(param.name, param.value);
  });

  // Add the file last (required by most upload services)
  if (file instanceof Buffer) {
    // Server-side: Convert Buffer to Blob
    const blob = new Blob([file]);
    formData.append("file", blob, filename);
  } else {
    // Client-side: File object
    formData.append("file", file);
  }

  const response = await fetch(stagedUrl, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error(`File upload failed: ${response.statusText}`);
  }

  return response;
}

/**
 * Step 3: Create permanent file record in Shopify
 * Returns the final CDN URL
 */
export async function createFileRecord(
  admin: AdminApiContext,
  resourceUrl: string,
  contentType: "IMAGE" | "VIDEO" | "FILE" = "IMAGE",
  alt?: string
) {
  const mutation = `
    mutation fileCreate($files: [FileCreateInput!]!) {
      fileCreate(files: $files) {
        files {
          ... on MediaImage {
            id
            alt
            fileStatus
            image {
              url
              width
              height
            }
          }
        }
        userErrors {
          field
          message
        }
      }
    }
  `;

  const response = await admin.graphql(mutation, {
    variables: {
      files: [
        {
          originalSource: resourceUrl,
          contentType,
          alt: alt || undefined,
        },
      ],
    },
  });

  const data = await response.json();

  if (data.data?.fileCreate?.userErrors?.length > 0) {
    throw new Error(
      `File creation failed: ${data.data.fileCreate.userErrors[0].message}`
    );
  }

  const file = data.data?.fileCreate?.files?.[0];

  if (!file) {
    throw new Error("Failed to create file record");
  }

  return file;
}

/**
 * Step 4: Poll for image URL after file creation
 * Shopify needs time to process the image before URL is available
 */
async function pollForImageUrl(
  admin: AdminApiContext,
  fileId: string,
  maxAttempts: number = 10,
  delayMs: number = 1000
): Promise<{ url: string; width?: number; height?: number } | null> {
  const query = `
    query getMediaImage($id: ID!) {
      node(id: $id) {
        ... on MediaImage {
          id
          image {
            url
            width
            height
          }
        }
      }
    }
  `;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    // Wait before polling (except first attempt)
    if (attempt > 1) {
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }

    const response = await admin.graphql(query, {
      variables: { id: fileId },
    });

    const data = await response.json();
    const imageUrl = data.data?.node?.image?.url;

    if (imageUrl) {
      return {
        url: imageUrl,
        width: data.data?.node?.image?.width,
        height: data.data?.node?.image?.height,
      };
    }
  }

  return null;
}

/**
 * Complete upload flow: Stages, uploads, and creates file record
 * Returns the final Shopify CDN URL
 */
export async function uploadImageToShopify(
  admin: AdminApiContext,
  file: File | Buffer,
  filename: string,
  mimeType: string,
  options?: {
    resource?: "IMAGE" | "PRODUCT_IMAGE" | "VIDEO" | "MODEL_3D";
    alt?: string;
  }
) {
  try {
    // Step 1: Create staged upload target
    const stagedTarget = await createStagedUploadTarget(
      admin,
      filename,
      mimeType,
      options?.resource
    );

    // Step 2: Upload file to staged URL
    await uploadFileToStaged(
      stagedTarget.url,
      stagedTarget.parameters,
      file,
      filename
    );

    // Step 3: Create permanent file record
    const fileRecord = await createFileRecord(
      admin,
      stagedTarget.resourceUrl,
      "IMAGE",
      options?.alt
    );

    // Step 4: Poll for image URL if not immediately available
    let imageUrl = fileRecord.image?.url;
    let width = fileRecord.image?.width;
    let height = fileRecord.image?.height;

    if (!imageUrl) {
      const pollResult = await pollForImageUrl(admin, fileRecord.id);

      if (pollResult) {
        imageUrl = pollResult.url;
        width = pollResult.width;
        height = pollResult.height;
      }
    }

    if (!imageUrl) {
      throw new Error("Image URL not available after processing. Please try again.");
    }

    return {
      success: true,
      url: imageUrl,
      fileId: fileRecord.id,
      width,
      height,
      fileStatus: fileRecord.fileStatus,
    };
  } catch (error) {
    console.error(`❌ Image upload failed:`, error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Upload failed",
    };
  }
}

/**
 * Helper to get file info from File or Buffer
 */
export function getFileInfo(file: File | Buffer, filename?: string) {
  if (file instanceof File) {
    return {
      filename: file.name,
      mimeType: file.type,
      size: file.size,
    };
  } else {
    // Buffer - need to infer or pass manually
    return {
      filename: filename || "upload.png",
      mimeType: getMimeTypeFromFilename(filename || "upload.png"),
      size: file.length,
    };
  }
}

/**
 * Simple MIME type detection from filename
 */
function getMimeTypeFromFilename(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  const mimeTypes: Record<string, string> = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    svg: "image/svg+xml",
  };
  return mimeTypes[ext || ""] || "application/octet-stream";
}
