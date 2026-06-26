import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { getShopPortalSettings, getPortalTemplate, compileTemplate, mergeSettings } from "../services/portal-templates.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);

  const url = new URL(request.url);
  const settingsParam = url.searchParams.get("settings");

  // Get shop's portal settings (pass admin to create metaobject for new shops)
  const shopSettings = await getShopPortalSettings(session.shop, admin);

  // Get active template
  let template = null;
  if (shopSettings.active_template_id) {
    template = await getPortalTemplate(shopSettings.active_template_id);
  }

  if (!template) {
    return new Response("No active template", { status: 400 });
  }

  // Parse preview settings from URL param or use shop settings
  let previewSettings = shopSettings.custom_settings;
  if (settingsParam) {
    try {
      previewSettings = JSON.parse(settingsParam);
    } catch (error) {
      console.error("Error parsing preview settings:", error);
    }
  }

  // Merge template defaults with preview settings
  const mergedSettings = mergeSettings(template.default_settings, previewSettings);

  // Compile CSS
  const compiledCSS = template.css_template
    ? compileTemplate(template.css_template, mergedSettings)
    : "";

  // Return HTML preview
  return new Response(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Portal Preview</title>
      <style>
        ${compiledCSS}

        /* Preview-specific styles */
        body {
          margin: 0;
          padding: 20px;
          font-family: sans-serif;
        }

        .preview-note {
          background: #fef3c7;
          padding: 12px;
          border-radius: 8px;
          margin-bottom: 20px;
          font-size: 14px;
          color: #92400e;
        }
      </style>
    </head>
    <body>
      <div class="preview-note">
        ⚠️ This is a preview. Your actual portal will look like this after saving.
      </div>

      <div class="page-width">
        <!-- Welcome Banner -->
        <div class="welcome-banner-container">
          <div class="welcome-banner-left">
            <h1 class="welcome-banner-heading">Hey John! Welcome back,</h1>
            <p class="welcome-banner-description">
              Manage your subscriptions and scheduled deliveries below.
            </p>
          </div>
          <div class="welcome-banner-right">
            <div class="welcome-banner-info">
              <p class="welcome-banner-label">Email :</p>
              <p class="welcome-banner-value">john@example.com</p>
            </div>
            <div class="welcome-banner-info">
              <p class="welcome-banner-label">Subscriptions :</p>
              <p class="welcome-banner-value">2 Active Subscriptions</p>
            </div>
          </div>
        </div>

        <!-- Sample Subscription Card -->
        <div class="subscription-card">
          <div class="subscription-header" style="display: flex; justify-content: space-between; margin-bottom: 16px;">
            <div>
              <h3 style="margin: 0 0 8px 0; font-size: 18px;">#SUB-12345</h3>
              <span class="badge-active" style="display: inline-block; margin-bottom: 8px;">Active</span>
              <p style="margin: 0; font-size: 14px; color: #666;">Next delivery: Dec 25, 2024</p>
            </div>
            <a href="#" class="view-details-btn">View Details</a>
          </div>

          <div class="product-card">
            <div style="display: flex; gap: 16px;">
              <div style="width: 80px; height: 80px; background: #f3f4f6; border-radius: 8px;"></div>
              <div>
                <h4 style="margin: 0 0 4px 0; font-size: 16px;">Sample Product</h4>
                <p style="margin: 0; color: #666; font-size: 14px;">Delivers monthly</p>
              </div>
            </div>
          </div>
        </div>

        <!-- Sidebar Preview (if enabled) -->
        ${mergedSettings.layout.showSidebar ? `
          <div class="nav-sidebar" style="max-width: 300px; margin-top: 24px;">
            <div class="nav-sidebar-header" style="margin-bottom: 16px;">
              <h2 style="margin: 0 0 8px 0; font-size: 20px;">Customer Portal</h2>
              <p style="margin: 0; color: #666; font-size: 14px;">Manage your subscriptions</p>
            </div>
            <a href="#" class="nav-link">
              <span>Your Subscriptions</span>
            </a>
            <div class="nav-divider"></div>
            <a href="#" class="nav-link">
              <span>Order History</span>
            </a>
          </div>
        ` : ''}
      </div>
    </body>
    </html>
  `, {
    headers: {
      "Content-Type": "text/html",
    },
  });
}
