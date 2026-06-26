// app/models/DynamicShippingIntelligence.server.ts
import { db } from "../db.server";
import { sessionTable, settingsTable, subscribeProductTable } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import Redis from 'ioredis';

let redis: Redis | null = null;

function getRedisConnection() {
  if (!redis) {
    if (!process.env.REDIS_URL) {
      console.error('❌ REDIS_URL environment variable is missing in DynamicShippingIntelligence');
      throw new Error('REDIS_URL environment variable is required');
    }
    console.log('🔍 REDIS_URL found in DynamicShippingIntelligence:', process.env.REDIS_URL);
    redis = new Redis(process.env.REDIS_URL);
  }
  return redis;
}

// ==========================================
// SHOP INTELLIGENCE DATA TYPES
// ==========================================

interface ShopGeographicProfile {
  shop: string;
  primaryCountry: string;
  timezone: string;
  currency: string;
  shippingOrigins: ShippingOrigin[];
  deliveryProfiles: DeliveryProfile[];
  lastUpdated: string;
}

interface ShippingOrigin {
  id: string;
  name: string;
  address: {
    country: string;
    province: string;
    city: string;
    zip?: string;
  };
  coordinates?: {
    lat: number;
    lng: number;
  };
  isDefault: boolean;
}

interface DeliveryProfile {
  id: string;
  name: string;
  isDefault: boolean;
  zones: ShippingZone[];
  productCount: number;
}

interface ShippingZone {
  id: string;
  name: string;
  countries: string[];
  provinces?: string[];
  methodDefinitions: ShippingMethod[];
}

interface ShippingMethod {
  id: string;
  name: string;
  handle: string;
  isCarrierCalculated: boolean;
  price?: {
    amount: string;
    currencyCode: string;
  };
  rateType: 'fixed' | 'calculated' | 'free';
}

// ==========================================
// DYNAMIC SHOP INTELLIGENCE EXTRACTOR
// ==========================================

class DynamicShopIntelligence {
  private static cache = new Map<string, ShopGeographicProfile>();
  
  /**
   * Get comprehensive shop shipping intelligence
   */
  static async getShopProfile(shop: string, admin: any): Promise<ShopGeographicProfile> {
    const cacheKey = `shop_profile:${shop}`;
    
    // Check cache first
    const cached = this.cache.get(cacheKey);
    if (cached && this.isCacheValid(cached)) {
      return cached;
    }

    try {
      // Extract shop data from Shopify
      const [shopData, locations, deliveryProfiles] = await Promise.all([
        this.extractShopBasicInfo(admin),
        this.extractShopLocations(admin),
        this.extractDeliveryProfiles(admin)
      ]);

      const profile: ShopGeographicProfile = {
        shop,
        primaryCountry: shopData.countryCode || 'US',
        timezone: shopData.timezone || 'UTC',
        currency: shopData.currency || 'USD',
        shippingOrigins: locations,
        deliveryProfiles: deliveryProfiles,
        lastUpdated: new Date().toISOString()
      };

      // Cache the profile
      this.cache.set(cacheKey, profile);
      
      // Also cache in Redis for persistence
      await getRedisConnection().setex(cacheKey, 3600, JSON.stringify(profile));
      
      return profile;
    } catch (error) {
      console.error(`Failed to extract shop profile for ${shop}:`, error);
      throw error;
    }
  }

  /**
   * Extract basic shop information
   */
  private static async extractShopBasicInfo(admin: any) {
    const query = `#graphql
      query {
        shop {
          id
          name
          ianaTimezone
          timezoneOffset
          currencyCode
          billingAddress {
            countryCode
            province
            city
            zip
          }
          shipsToCountries
          countriesInShippingZones {
            countryCodes
          }
        }
      }
    `;

    const response = await admin.request(query);
    const shop = response.data?.shop;
    
    return {
      id: shop?.id,
      name: shop?.name,
      timezone: shop?.ianaTimezone,
      currency: shop?.currencyCode,
      countryCode: shop?.billingAddress?.countryCode,
      province: shop?.billingAddress?.province,
      city: shop?.billingAddress?.city,
      zip: shop?.billingAddress?.zip,
      shipsToCountries: shop?.shipsToCountries || [],
      countriesInShippingZones: shop?.countriesInShippingZones?.countryCodes || []
    };
  }

  /**
   * Extract shop locations/fulfillment centers
   */
  private static async extractShopLocations(admin: any): Promise<ShippingOrigin[]> {
    const query = `#graphql
      query {
        locations(first: 10) {
          nodes {
            id
            name
            isActive
            fulfillsOnlineOrders
            shipsInventory
            address {
              countryCode
              province
              city
              zip
              latitude
              longitude
            }
          }
        }
      }
    `;

    const response = await admin.request(query);
    const locations = response.data?.locations?.nodes || [];
    
    return locations
      .filter((loc: any) => loc.isActive && loc.fulfillsOnlineOrders)
      .map((loc: any, index: number) => ({
        id: loc.id,
        name: loc.name,
        address: {
          country: loc.address?.countryCode || 'US',
          province: loc.address?.province || '',
          city: loc.address?.city || '',
          zip: loc.address?.zip
        },
        coordinates: loc.address?.latitude && loc.address?.longitude ? {
          lat: parseFloat(loc.address.latitude),
          lng: parseFloat(loc.address.longitude)
        } : undefined,
        isDefault: index === 0 // First active location is default
      }));
  }

  /**
   * Extract delivery profiles with zones and methods
   */
  private static async extractDeliveryProfiles(admin: any): Promise<DeliveryProfile[]> {
    const query = `#graphql
      query {
        deliveryProfiles(first: 25) {
          edges {
            node {
              id
              name
              default
              productVariantsCount {
                count
              }
              profileLocationGroups {
                locationGroupZones(first: 20) {
                  edges {
                    node {
                      id
                      zone {
                        id
                        name
                        countries {
                          __typename
                          ... on DeliveryCountryCodeOrRestOfWorld {
                            code
                            name
                            provinces {
                              code
                              name
                            }
                          }
                        }
                      }
                      methodDefinitions(first: 15) {
                        edges {
                          node {
                            id
                            name
                            rateProvider {
                              __typename
                              ... on DeliveryRateDefinition {
                                price {
                                  amount
                                  currencyCode
                                }
                              }
                              ... on DeliveryParticipant {
                                id
                                participantServices {
                                  active
                                  name
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    `;

    const response = await admin.request(query);
    const profiles = response.data?.deliveryProfiles?.edges || [];
    
    return profiles.map((profileEdge: any) => {
      const profile = profileEdge.node;
      
      const zones = profile.profileLocationGroups?.flatMap((group: any) =>
        group.locationGroupZones?.edges?.map((zoneEdge: any) => {
          const zoneNode = zoneEdge.node;
          const zone = zoneNode.zone;
          
          return {
            id: zone.id,
            name: zone.name,
            countries: zone.countries?.map((country: any) => country.code).filter(Boolean) || [],
            provinces: zone.countries?.flatMap((country: any) => 
              country.provinces?.map((province: any) => province.code).filter(Boolean) || []
            ).filter(Boolean) || [],
            methodDefinitions: zoneNode.methodDefinitions?.edges?.map((methodEdge: any) => {
              const method = methodEdge.node;
              const rateProvider = method.rateProvider;
              
              const isCarrierCalculated = rateProvider?.__typename === 'DeliveryParticipant';
              
              return {
                id: method.id,
                name: method.name,
                handle: method.id, // Use ID as handle fallback
                isCarrierCalculated,
                price: isCarrierCalculated ? null : rateProvider?.price,
                rateType: isCarrierCalculated ? 'calculated' : 
                         (rateProvider?.price?.amount === '0.0' ? 'free' : 'fixed')
              };
            }) || []
          };
        }) || []
      ) || [];

      return {
        id: profile.id,
        name: profile.name,
        isDefault: profile.default,
        zones,
        productCount: profile.productVariantsCount?.count || 0
      };
    });
  }

  private static isCacheValid(profile: ShopGeographicProfile): boolean {
    const maxAge = 30 * 60 * 1000; // 30 minutes
    return Date.now() - new Date(profile.lastUpdated).getTime() < maxAge;
  }
}

// ==========================================
// DYNAMIC GEOGRAPHIC ZONE DETECTOR
// ==========================================

class DynamicGeographicDetector {
  /**
   * Detect shipping relationship between shop and destination
   */
  static detectShippingRelationship(
    shopProfile: ShopGeographicProfile,
    destination: any
  ): {
    relationship: 'domestic' | 'international' | 'regional';
    zone: string;
    confidence: number;
  } {
    // Add safety checks
    if (!shopProfile || !destination) {
      return {
        relationship: 'international',
        zone: 'international', 
        confidence: 0.5
      };
    }

    const destCountry = this.normalizeCountryCode(destination.country);
    const shopCountry = shopProfile.primaryCountry;
    
    // Check if destination matches shop's primary country
    if (destCountry === shopCountry) {
      return {
        relationship: 'domestic',
        zone: 'domestic',
        confidence: 0.95
      };
    }

    // Check if destination is in shop's shipping zones
    const isInShippingZones = this.isDestinationInShippingZones(
      shopProfile.deliveryProfiles || [],
      destCountry,
      destination.province
    );

    if (isInShippingZones) {
      return {
        relationship: 'regional',
        zone: 'regional',
        confidence: 0.85
      };
    }

    return {
      relationship: 'international',
      zone: 'international',
      confidence: 0.75
    };
  }

  /**
   * Calculate distance-based shipping classification
   */
  static calculateDistanceZone(
    shopProfile: ShopGeographicProfile,
    destination: any
  ): string {
    if (!shopProfile.shippingOrigins?.[0]?.coordinates) {
      return 'standard';
    }

    const origin = shopProfile.shippingOrigins[0].coordinates;
    const destCoords = this.geocodeDestination(destination);
    
    if (!destCoords) {
      return 'standard';
    }

    const distance = this.calculateHaversineDistance(
      origin.lat, origin.lng,
      destCoords.lat, destCoords.lng
    );

    // Dynamic distance thresholds based on shop's country
    const thresholds = this.getDistanceThresholds(shopProfile.primaryCountry);
    
    if (distance <= thresholds.local) return 'local';
    if (distance <= thresholds.regional) return 'regional';
    if (distance <= thresholds.national) return 'national';
    return 'international';
  }

  private static isDestinationInShippingZones(
    profiles: DeliveryProfile[],
    countryCode: string,
    province?: string
  ): boolean {
    return profiles.some(profile =>
      profile.zones.some(zone => {
        const hasCountry = zone.countries.includes(countryCode);
        if (!hasCountry) return false;
        
        // If no province specified or zone has no province restrictions
        if (!province || !zone.provinces?.length) return true;
        
        // Check if province is in zone
        return zone.provinces.includes(province);
      })
    );
  }

  private static normalizeCountryCode(country: string): string {
    if (!country) return 'US';
    
    // Handle common variations
    const normalized = country.toUpperCase();
    const mapping: Record<string, string> = {
      'INDIA': 'IN',
      'UNITED STATES': 'US',
      'UNITED KINGDOM': 'GB',
      'CANADA': 'CA',
      'AUSTRALIA': 'AU'
    };
    
    return mapping[normalized] || normalized;
  }

  private static geocodeDestination(destination: any): { lat: number; lng: number } | null {
    // Simplified geocoding - in production, use a proper geocoding service
    // This is a fallback for demonstration
    const countryCoords: Record<string, { lat: number; lng: number }> = {
      'US': { lat: 39.8283, lng: -98.5795 },
      'CA': { lat: 56.1304, lng: -106.3468 },
      'GB': { lat: 55.3781, lng: -3.4360 },
      'IN': { lat: 20.5937, lng: 78.9629 },
      'AU': { lat: -25.2744, lng: 133.7751 }
    };
    
    const country = this.normalizeCountryCode(destination.country);
    return countryCoords[country] || null;
  }

  private static calculateHaversineDistance(
    lat1: number, lon1: number,
    lat2: number, lon2: number
  ): number {
    const R = 6371; // Earth's radius in kilometers
    const dLat = this.toRadians(lat2 - lat1);
    const dLon = this.toRadians(lon2 - lon1);
    
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(this.toRadians(lat1)) * Math.cos(this.toRadians(lat2)) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private static toRadians(degrees: number): number {
    return degrees * (Math.PI / 180);
  }

  private static getDistanceThresholds(country: string): Record<string, number> {
    // Distance thresholds in kilometers, customized by country
    const thresholds: Record<string, Record<string, number>> = {
      'US': { local: 100, regional: 500, national: 2000 },
      'CA': { local: 150, regional: 800, national: 3000 },
      'IN': { local: 50, regional: 300, national: 1500 },
      'AU': { local: 200, regional: 1000, national: 3000 },
      'GB': { local: 50, regional: 200, national: 500 }
    };
    
    return thresholds[country] || thresholds['US'];
  }
}

// ==========================================
// DYNAMIC RATE FILTER ENGINE
// ==========================================

class DynamicRateFilter {
  /**
   * Filter rates based on shipping relationship and shop configuration
   */
  static filterRatesForDestination(
    rates: any[],
    shopProfile: ShopGeographicProfile,
    destination: any,
    duration: number
  ): any[] {
    const relationship = DynamicGeographicDetector.detectShippingRelationship(
      shopProfile,
      destination
    );

    console.log(`🌍 Detected ${relationship.relationship} shipping for ${destination.country}`);

    // Apply relationship-based filtering
    let filteredRates = this.filterByRelationship(rates, relationship.relationship);
    
    // Remove duplicates by name
    filteredRates = this.removeDuplicateRates(filteredRates);
    
    // Sort by preference
    filteredRates = this.sortByPreference(filteredRates, relationship.relationship);
    
    // Apply duration-based pricing
    return this.applyDurationPricing(filteredRates, duration, shopProfile.currency);
  }

  private static filterByRelationship(rates: any[], relationship: string): any[] {
    return rates.filter(rate => {
      const name = rate.rateName?.toLowerCase() || '';
      
      switch (relationship) {
        case 'domestic':
          // Exclude explicitly international rates
          return !this.isInternationalRate(name) && !this.isRemoteRate(name);
          
        case 'international':
          // Include international rates and carrier calculated
          return this.isInternationalRate(name) || rate.isCarrierCalculated;
          
        case 'regional':
          // Include all except clearly international
          return !this.isInternationalRate(name) || rate.isCarrierCalculated;
          
        default:
          return true;
      }
    });
  }

  private static isInternationalRate(name: string): boolean {
    const internationalKeywords = [
      'international', 'overseas', 'worldwide', 'global', 
      'cross-border', 'export', 'foreign'
    ];
    return internationalKeywords.some(keyword => name.includes(keyword));
  }

  private static isRemoteRate(name: string): boolean {
    const remoteKeywords = ['remote', 'rural', 'extended', 'outer'];
    return remoteKeywords.some(keyword => name.includes(keyword));
  }

  private static removeDuplicateRates(rates: any[]): any[] {
    const seen = new Set<string>();
    return rates.filter(rate => {
      const key = rate.rateName?.toLowerCase();
      if (seen.has(key)) {
        return false;
      }
      seen.add(key);
      return true;
    });
  }

  private static sortByPreference(rates: any[], relationship: string): any[] {
    return rates.sort((a, b) => {
      const aPriority = this.getRatePriority(a, relationship);
      const bPriority = this.getRatePriority(b, relationship);
      return aPriority - bPriority;
    });
  }

  private static getRatePriority(rate: any, relationship: string): number {
    const name = rate.rateName?.toLowerCase() || '';
    const price = parseFloat(rate.rawPrice?.amount || '999999');
    
    // Lower number = higher priority
    if (relationship === 'domestic') {
      if (name.includes('free') && price === 0) return 1;
      if (name.includes('standard') && !rate.isCarrierCalculated) return 2;
      if (name.includes('express') && !rate.isCarrierCalculated) return 3;
      if (rate.isCarrierCalculated) return 4;
      return 5;
    }
    
    if (relationship === 'international') {
      if (rate.isCarrierCalculated) return 1;
      if (name.includes('express')) return 2;
      if (name.includes('standard')) return 3;
      return 4;
    }
    
    // Regional
    if (rate.isCarrierCalculated) return 1;
    if (name.includes('standard')) return 2;
    if (name.includes('express')) return 3;
    return 4;
  }

  private static applyDurationPricing(
    rates: any[],
    duration: number,
    currency: string
  ): any[] {
    return rates.map(rate => {
      if (!rate.rawPrice?.amount) return rate;
      
      const baseAmount = parseFloat(rate.rawPrice.amount);
      const totalAmount = baseAmount * duration;
      
      return {
        ...rate,
        calculatedPrice: {
          amount: totalAmount.toString(),
          currencyCode: currency
        }
      };
    });
  }
}

// ==========================================
// BACKUP RATE GENERATOR
// ==========================================

class DynamicBackupRateGenerator {
  /**
   * Generate backup rates based on shop profile and destination
   */
  static generateBackupRates(
    shopProfile: ShopGeographicProfile,
    destination: any,
    duration: number
  ): any[] {
    const relationship = DynamicGeographicDetector.detectShippingRelationship(
      shopProfile,
      destination
    );

    const baseRates = this.getBaseRatesForRelationship(
      relationship.relationship,
      shopProfile.currency
    );

    return baseRates.map((baseRate, index) => ({
      rateName: `${baseRate.name} (${duration} deliveries) - Backup`,
      rateHandle: `backup-${baseRate.code}-${index}`,
      ratePrice: `${baseRate.price * duration}.0 ${shopProfile.currency}`,
      priceType: 'backup',
      isCarrierCalculated: false,
      rawPrice: {
        amount: (baseRate.price * duration).toString(),
        currencyCode: shopProfile.currency
      },
      zone: relationship.relationship
    }));
  }

  private static getBaseRatesForRelationship(
    relationship: string,
    currency: string
  ): Array<{ name: string; price: number; code: string }> {
    // Base prices adjusted by currency
    const currencyMultiplier = this.getCurrencyMultiplier(currency);
    
    switch (relationship) {
      case 'domestic':
        return [
          { name: 'Standard Shipping', price: 5 * currencyMultiplier, code: 'domestic-standard' },
          { name: 'Express Shipping', price: 15 * currencyMultiplier, code: 'domestic-express' }
        ];
        
      case 'international':
        return [
          { name: 'International Standard', price: 25 * currencyMultiplier, code: 'intl-standard' },
          { name: 'International Express', price: 50 * currencyMultiplier, code: 'intl-express' }
        ];
        
      case 'regional':
        return [
          { name: 'Regional Shipping', price: 10 * currencyMultiplier, code: 'regional-standard' },
          { name: 'Regional Express', price: 20 * currencyMultiplier, code: 'regional-express' }
        ];
        
      default:
        return [
          { name: 'Standard Shipping', price: 10 * currencyMultiplier, code: 'backup-standard' }
        ];
    }
  }

  private static getCurrencyMultiplier(currency: string): number {
    // Rough multipliers to adjust base USD prices to local currency
    const multipliers: Record<string, number> = {
      'USD': 1,
      'EUR': 0.85,
      'GBP': 0.75,
      'CAD': 1.25,
      'AUD': 1.35,
      'INR': 75,
      'JPY': 110
    };
    
    return multipliers[currency] || 1;
  }
}

// ==========================================
// MAIN EXPORTED FUNCTIONS
// ==========================================

/**
 * Get optimized shipping rates using dynamic shop intelligence
 */
export async function getDynamicShippingRates(
  planReferenceCode: string,
  shop: string,
  destination: any,
  duration: number,
  admin: any
) {
  try {
    console.log(`🚀 Getting dynamic shipping rates for shop: ${shop}`);
    
    // Get shop profile
    const shopProfile = await DynamicShopIntelligence.getShopProfile(shop, admin);
    
    // Get plan rates from database (your existing logic)
    const planData = await getExistingPlanRates(planReferenceCode, shop);
    
    if (!planData || !planData.rates?.length) {
      console.log(`⚠️ No plan data found, generating backup rates`);
      const backupRates = DynamicBackupRateGenerator.generateBackupRates(
        shopProfile,
        destination,
        duration
      );
      
      return {
        rates: backupRates,
        metadata: {
          source: 'backup',
          shopProfile: {
            country: shopProfile.primaryCountry,
            currency: shopProfile.currency
          },
          relationship: DynamicGeographicDetector.detectShippingRelationship(
            shopProfile,
            destination
          )
        }
      };
    }

    // Filter rates using dynamic intelligence
    const filteredRates = DynamicRateFilter.filterRatesForDestination(
      planData.rates,
      shopProfile,
      destination,
      duration
    );

    console.log(`✅ Filtered ${planData.rates.length} rates to ${filteredRates.length} for ${shop}`);
    
    return {
      rates: filteredRates,
      productVariantId: planData.productVariantId,
      metadata: {
        source: 'filtered',
        shopProfile: {
          country: shopProfile.primaryCountry,
          currency: shopProfile.currency
        },
        relationship: DynamicGeographicDetector.detectShippingRelationship(
          shopProfile,
          destination
        )
      }
    };

  } catch (error) {
    console.error(`❌ Error in getDynamicShippingRates:`, error);
    
    // Fallback to simple backup rates
    const backupRates = [{
      rateName: `Standard Shipping (${duration} deliveries) - Fallback`,
      rateHandle: 'fallback-standard',
      ratePrice: `${10 * duration}.0 USD`,
      priceType: 'fallback',
      isCarrierCalculated: false,
      rawPrice: {
        amount: (10 * duration).toString(),
        currencyCode: 'USD'
      }
    }];
    
    return {
      rates: backupRates,
      metadata: {
        source: 'fallback',
        error: error.message
      }
    };
  }
}

/**
 * Generate dynamic cache key based on shop profile
 */
export function generateDynamicCacheKey(
  shop: string,
  planCode: string,
  destination: any,
  duration: number
): string {
  // Create a normalized key that considers shop's geographic context
  const destNormalized = `${destination.country}-${destination.province || 'any'}`;
  const postal = destination.zip?.substring(0, 3) || 'npc';
  
  return `dynamic_rates:${shop}:${planCode}:${destNormalized}:${postal}:${duration}`;
}

/**
 * Helper to get existing plan rates from your database
 */
async function getExistingPlanRates(planReferenceCode: string, shop: string) {
  try {
    // Parse the plan reference code
    const [optionCodeStr, serialNumberStr] = planReferenceCode.split("-");
    const optionCode = parseInt(optionCodeStr);
    const serialNumber = parseInt(serialNumberStr);

    // Get plan products from database (using your existing schema)
    const planProducts = await db
      .select({
        shipping_rates: subscribeProductTable.shipping_rates,
        productVariantId: subscribeProductTable.productVariantId,
      })
      .from(subscribeProductTable)
      .where(eq(subscribeProductTable.shop, shop));

    // Find matching product (you may need to adjust this logic)
    const matchingProduct = planProducts.find(product => {
      // Your existing matching logic here
      return true; // Placeholder
    });

    if (!matchingProduct?.shipping_rates) {
      return null;
    }

    const shippingData = matchingProduct.shipping_rates as any;
    
    return {
      rates: shippingData.rates || [],
      productVariantId: matchingProduct.productVariantId
    };
  } catch (error) {
    console.error('Error getting existing plan rates:', error);
    return null;
  }
}

// Export classes for advanced usage
export {
  DynamicShopIntelligence,
  DynamicGeographicDetector,
  DynamicRateFilter,
  DynamicBackupRateGenerator
};