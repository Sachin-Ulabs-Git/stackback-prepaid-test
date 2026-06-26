// app/routes/api.shop-queue-cleanup.tsx
import type { ActionFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { cleanupShopQueue } from '../services/queue/shop-queue-manager';

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== 'POST') {
    return json({ success: false, error: 'Method not allowed' }, { status: 405 });
  }

  try {
    const { shop } = await request.json();
    
    if (!shop) {
      return json({ success: false, error: 'Shop parameter is required' }, { status: 400 });
    }

    console.log(`🧹 API: Cleaning up queue for shop: ${shop}`);
    
    const result = await cleanupShopQueue(shop);
    
    console.log(`✅ API: Queue cleanup result:`, result);
    
    return json(result);
    
  } catch (error) {
    console.error('❌ API: Queue cleanup error:', error);
    return json({ 
      success: false, 
      error: error.message || 'Unknown error occurred' 
    }, { status: 500 });
  }
}

export async function loader() {
  return json({ success: false, error: 'Method not allowed' }, { status: 405 });
}