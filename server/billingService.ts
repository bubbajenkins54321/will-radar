import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  BillingCycle,
  BillingInvoice,
  BillingPlanSpec,
  BillingSummary,
  PaymentMethodSummary,
  PlanTierId,
  PlanUsageState,
  SubscriptionStatus,
} from '../src/types/platform.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '..', '.data');
const BILLING_FILE = path.resolve(DATA_DIR, 'billing-state.json');

export const BILLING_PLANS: BillingPlanSpec[] = [
  {
    id: 'scout',
    name: 'Scout',
    monthlyUsd: 0,
    annualUsd: 0,
    tagline: 'Core tactical meteorology and public OSINT telemetry.',
    aiDailyLimit: 25,
    reconDailyLimit: 15,
    highlights: [
      '3D Globe + 2D Map (Esri, OSM, Blue Marble, 50m vectors)',
      'All 12 Ventusky weather layers & RainViewer radar',
      '9 OSINT live feeds & Great-Circle Ruler',
      'Arthur browser SmolLM2 & Web Speech voice',
    ],
  },
  {
    id: 'pro',
    name: 'Operator Pro',
    monthlyUsd: 19,
    annualUsd: 180,
    tagline: 'High-resolution cartography, dual-NWP divergence, and full Arthur voice.',
    aiDailyLimit: 250,
    reconDailyLimit: 200,
    highlights: [
      'Everything in Scout plus NASA VIIRS live daily imagery',
      'On-demand 10m Ultra-HD coastlines & deep zoom vectors',
      'Dual NWP Model Side-by-Side Comparison & divergence deltas',
      'Priority Sherpa-ONNX neural voice & uncapped Arthur tuning',
    ],
  },
  {
    id: 'enterprise',
    name: 'Command Enterprise',
    monthlyUsd: 99,
    annualUsd: 948,
    tagline: 'Automated MCP exports, programmatic REST API keys, and unlimited recon.',
    aiDailyLimit: null,
    reconDailyLimit: null,
    highlights: [
      'Everything in Operator Pro with zero rate throttling',
      'Full MCP Intelligence Bundle JSON copy & file export',
      'Programmable SHA-256 authenticated REST API keys',
      'Dedicated /api/v1/telemetry live weather & OSINT feed endpoint',
    ],
  },
];

const PROMO_DISCOUNTS: Record<string, number> = {
  OSIRIS20: 0.2,
  SCHOPENHAUER: 0.15,
};

interface PersistedBillingState {
  activePlan: PlanTierId;
  billingCycle: BillingCycle;
  status: SubscriptionStatus;
  customerEmail: string;
  paymentMethod: PaymentMethodSummary | null;
  currentPeriodEnd: string;
  usage: PlanUsageState;
  invoices: BillingInvoice[];
}

function todayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function defaultPeriodEnd(cycle: BillingCycle): string {
  const d = new Date();
  d.setDate(d.getDate() + (cycle === 'annual' ? 365 : 30));
  return d.toISOString();
}

function defaultState(): PersistedBillingState {
  return {
    activePlan: 'scout',
    billingCycle: 'monthly',
    status: 'active',
    customerEmail: 'operator@willandradar.local',
    paymentMethod: null,
    currentPeriodEnd: defaultPeriodEnd('monthly'),
    usage: {
      dailyAiTurns: 0,
      dailyReconRuns: 0,
      resetDate: todayDateKey(),
    },
    invoices: [],
  };
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readBillingState(): PersistedBillingState {
  try {
    ensureDataDir();
    if (!fs.existsSync(BILLING_FILE)) {
      return defaultState();
    }
    const raw = fs.readFileSync(BILLING_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedBillingState>;
    const base = defaultState();
    const merged: PersistedBillingState = {
      ...base,
      ...parsed,
      usage:
        parsed.usage?.resetDate === todayDateKey()
          ? parsed.usage
          : { dailyAiTurns: 0, dailyReconRuns: 0, resetDate: todayDateKey() },
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
    };
    return merged;
  } catch {
    return defaultState();
  }
}

function writeBillingState(state: PersistedBillingState): void {
  ensureDataDir();
  if (!BILLING_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid billing store path boundary');
  }
  fs.writeFileSync(BILLING_FILE, JSON.stringify(state, null, 2), 'utf8');
}

export function isStripeConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      (process.env.STRIPE_PRICE_PRO || process.env.STRIPE_PRICE_ENTERPRISE),
  );
}

export function getBillingSummary(): BillingSummary {
  const state = readBillingState();
  return {
    activePlan: state.activePlan,
    billingCycle: state.billingCycle,
    status: state.status,
    customerEmail: state.customerEmail,
    paymentMethod: state.paymentMethod,
    currentPeriodEnd: state.currentPeriodEnd,
    stripeConfigured: isStripeConfigured(),
    usage: state.usage,
    plans: BILLING_PLANS,
    invoices: state.invoices,
  };
}

export function getActivePlanLimits(): {
  plan: PlanTierId;
  aiDailyLimit: number | null;
  reconDailyLimit: number | null;
} {
  const state = readBillingState();
  const spec = BILLING_PLANS.find((p) => p.id === state.activePlan) ?? BILLING_PLANS[0];
  return {
    plan: state.activePlan,
    aiDailyLimit: spec.aiDailyLimit,
    reconDailyLimit: spec.reconDailyLimit,
  };
}

export function incrementUsageCounter(kind: 'ai' | 'recon'): PlanUsageState {
  const state = readBillingState();
  if (kind === 'ai') {
    state.usage.dailyAiTurns += 1;
  } else {
    state.usage.dailyReconRuns += 1;
  }
  writeBillingState(state);
  return state.usage;
}

function normalizeEmail(raw: string | undefined): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean) || clean.length > 120) {
    throw new Error('Please enter a valid billing email address.');
  }
  return clean;
}

function normalizePaymentMethod(input: {
  brand?: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
}): PaymentMethodSummary {
  const rawBrand = String(input.brand || 'Visa').trim();
  const brand: PaymentMethodSummary['brand'] =
    rawBrand === 'Mastercard' || rawBrand === 'Amex' || rawBrand === 'Invoice' ? rawBrand : 'Visa';
  const last4 = String(input.last4 || '').replace(/\D/g, '');
  if (!/^\d{4}$/.test(last4)) {
    throw new Error('Card summary requires the last 4 digits only (never full card numbers).');
  }
  const expMonth = Number(input.expMonth ?? 12);
  const expYear = Number(input.expYear ?? 2029);
  if (
    !Number.isInteger(expMonth) ||
    expMonth < 1 ||
    expMonth > 12 ||
    !Number.isInteger(expYear) ||
    expYear < 2025 ||
    expYear > 2040
  ) {
    throw new Error('Expiration month/year is out of valid range.');
  }
  return { brand, last4, expMonth, expYear };
}

export async function processUnifiedCheckout(input: {
  targetPlan: PlanTierId;
  cycle: BillingCycle;
  customerEmail: string;
  paymentBrand?: string;
  paymentLast4?: string;
  expMonth?: number;
  expYear?: number;
  promoCode?: string;
  appOrigin?: string;
}): Promise<{
  mode: 'stripe_redirect' | 'unified_gateway';
  checkoutUrl?: string;
  invoice?: BillingInvoice;
  summary: BillingSummary;
}> {
  const planSpec = BILLING_PLANS.find((p) => p.id === input.targetPlan);
  if (!planSpec) {
    throw new Error('Unsupported subscription plan.');
  }
  const cycle: BillingCycle = input.cycle === 'annual' ? 'annual' : 'monthly';
  const email = normalizeEmail(input.customerEmail);

  // Downgrading to free Scout tier
  if (planSpec.id === 'scout') {
    const state = readBillingState();
    state.activePlan = 'scout';
    state.billingCycle = cycle;
    state.status = 'active';
    state.customerEmail = email;
    state.currentPeriodEnd = defaultPeriodEnd(cycle);
    writeBillingState(state);
    return { mode: 'unified_gateway', summary: getBillingSummary() };
  }

  // Server-authoritative pricing & promo calculation
  const basePrice = cycle === 'annual' ? planSpec.annualUsd : planSpec.monthlyUsd;
  const cleanPromo = String(input.promoCode || '').trim().toUpperCase();
  const discountRate = PROMO_DISCOUNTS[cleanPromo] ?? 0;
  const finalAmountUsd = Math.round(basePrice * (1 - discountRate) * 100) / 100;

  // Live Stripe Checkout Session when server Stripe secrets are configured
  const stripeSecret = process.env.STRIPE_SECRET_KEY;
  const stripePriceId =
    planSpec.id === 'pro' ? process.env.STRIPE_PRICE_PRO : process.env.STRIPE_PRICE_ENTERPRISE;

  if (stripeSecret && stripePriceId) {
    const origin =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL.replace(/\/+$/, '')
        : input.appOrigin || 'http://127.0.0.1:3000';

    const form = new URLSearchParams({
      mode: 'subscription',
      customer_email: email,
      'line_items[0][price]': stripePriceId,
      'line_items[0][quantity]': '1',
      success_url: `${origin}/?billing=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/?billing=canceled`,
      'metadata[targetPlan]': planSpec.id,
      'metadata[cycle]': cycle,
    });

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeSecret}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(12000),
    });

    const stripeJson = (await stripeRes.json()) as { url?: string; error?: { message?: string } };
    if (!stripeRes.ok || !stripeJson.url) {
      throw new Error(stripeJson.error?.message || 'Stripe Checkout session creation failed.');
    }

    const state = readBillingState();
    state.customerEmail = email;
    writeBillingState(state);

    return {
      mode: 'stripe_redirect',
      checkoutUrl: stripeJson.url,
      summary: getBillingSummary(),
    };
  }

  // Unified Built-In Gateway Checkout (validates summary metadata, updates plan, records receipt)
  const pm = normalizePaymentMethod({
    brand: input.paymentBrand,
    last4: input.paymentLast4,
    expMonth: input.expMonth,
    expYear: input.expYear,
  });

  const state = readBillingState();
  state.activePlan = planSpec.id;
  state.billingCycle = cycle;
  state.status = 'active';
  state.customerEmail = email;
  state.paymentMethod = pm;
  state.currentPeriodEnd = defaultPeriodEnd(cycle);

  const invoice: BillingInvoice = {
    id: `inv_${crypto.randomBytes(5).toString('hex')}`,
    createdAt: new Date().toISOString(),
    plan: planSpec.id,
    cycle,
    amountUsd: finalAmountUsd,
    status: 'paid',
    methodSummary: `${pm.brand} •••• ${pm.last4}`,
    mode: 'unified_gateway',
    promoApplied: discountRate > 0 ? cleanPromo : undefined,
  };

  state.invoices = [invoice, ...state.invoices].slice(0, 25);
  writeBillingState(state);

  return {
    mode: 'unified_gateway',
    invoice,
    summary: getBillingSummary(),
  };
}

export function updateBillingPortal(input: {
  action: 'update_profile' | 'cancel_subscription';
  customerEmail?: string;
  paymentBrand?: string;
  paymentLast4?: string;
  expMonth?: number;
  expYear?: number;
}): BillingSummary {
  const state = readBillingState();

  if (input.action === 'cancel_subscription') {
    state.activePlan = 'scout';
    state.status = 'canceled';
    writeBillingState(state);
    return getBillingSummary();
  }

  if (input.customerEmail !== undefined) {
    state.customerEmail = normalizeEmail(input.customerEmail);
  }
  if (input.paymentLast4 !== undefined) {
    state.paymentMethod = normalizePaymentMethod({
      brand: input.paymentBrand,
      last4: input.paymentLast4,
      expMonth: input.expMonth,
      expYear: input.expYear,
    });
  }
  writeBillingState(state);
  return getBillingSummary();
}

export function verifyAndProcessStripeWebhook(rawBody: Buffer, sigHeader: string | undefined): {
  received: boolean;
  eventType?: string;
} {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error('STRIPE_WEBHOOK_SECRET is not configured.');
  }
  if (!sigHeader) {
    throw new Error('Missing Stripe-Signature header.');
  }

  const parts = Object.fromEntries(
    sigHeader.split(',').map((pair) => {
      const [k, v] = pair.split('=');
      return [k?.trim(), v?.trim()];
    }),
  );

  const timestamp = parts.t;
  const v1 = parts.v1;
  if (!timestamp || !v1) {
    throw new Error('Malformed Stripe-Signature header.');
  }

  const signedPayload = `${timestamp}.${rawBody.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', secret).update(signedPayload, 'utf8').digest('hex');

  const expectedBuf = Buffer.from(expected, 'hex');
  const providedBuf = Buffer.from(v1, 'hex');
  if (
    expectedBuf.length !== providedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, providedBuf)
  ) {
    throw new Error('Invalid Stripe webhook signature.');
  }

  const event = JSON.parse(rawBody.toString('utf8')) as {
    type?: string;
    data?: {
      object?: {
        customer_email?: string;
        amount_total?: number;
        metadata?: { targetPlan?: PlanTierId; cycle?: BillingCycle };
      };
    };
  };

  if (event.type === 'checkout.session.completed') {
    const obj = event.data?.object;
    const targetPlan = obj?.metadata?.targetPlan;
    const cycle: BillingCycle = obj?.metadata?.cycle === 'annual' ? 'annual' : 'monthly';
    if (targetPlan === 'pro' || targetPlan === 'enterprise') {
      const state = readBillingState();
      state.activePlan = targetPlan;
      state.billingCycle = cycle;
      state.status = 'active';
      if (obj?.customer_email) state.customerEmail = obj.customer_email;
      state.currentPeriodEnd = defaultPeriodEnd(cycle);
      const webhookInvoice: BillingInvoice = {
        id: `inv_${crypto.randomBytes(5).toString('hex')}`,
        createdAt: new Date().toISOString(),
        plan: targetPlan,
        cycle,
        amountUsd: Math.round(((obj?.amount_total ?? 0) / 100) * 100) / 100,
        status: 'paid',
        methodSummary: 'Stripe Checkout',
        mode: 'stripe',
      };
      state.invoices = [webhookInvoice, ...state.invoices].slice(0, 25);
      writeBillingState(state);
    }
  } else if (event.type === 'customer.subscription.deleted') {
    const state = readBillingState();
    state.activePlan = 'scout';
    state.status = 'canceled';
    writeBillingState(state);
  }

  return { received: true, eventType: event.type };
}
