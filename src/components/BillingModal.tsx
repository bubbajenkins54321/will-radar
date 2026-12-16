import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  ExternalLink,
  Key,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ApiKeyPublicRecord,
  BillingCycle,
  BillingSummary,
  PlanTierId,
} from '../types/platform.ts';

type BillingSection = 'plans' | 'invoices' | 'keys';

interface BillingModalProps {
  open: boolean;
  gateReason: string | null;
  summary: BillingSummary;
  onClose: () => void;
  onSummaryChange: (next: BillingSummary) => void;
}

export default function BillingModal({
  open,
  gateReason,
  summary,
  onClose,
  onSummaryChange,
}: BillingModalProps) {
  const [section, setSection] = useState<BillingSection>('plans');
  const [cycle, setCycle] = useState<BillingCycle>(summary.billingCycle || 'monthly');
  const [checkoutTarget, setCheckoutTarget] = useState<PlanTierId | null>(null);

  // Unified Checkout Form State (summary fields only — never PAN/CVV)
  const [customerEmail, setCustomerEmail] = useState(summary.customerEmail || 'operator@willandradar.local');
  const [paymentBrand, setPaymentBrand] = useState<'Visa' | 'Mastercard' | 'Amex' | 'Invoice'>(
    summary.paymentMethod?.brand ?? 'Visa',
  );
  const [paymentLast4, setPaymentLast4] = useState(summary.paymentMethod?.last4 ?? '4242');
  const [expMonth, setExpMonth] = useState(String(summary.paymentMethod?.expMonth ?? 12));
  const [expYear, setExpYear] = useState(String(summary.paymentMethod?.expYear ?? 2029));
  const [promoCode, setPromoCode] = useState('');
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutMessage, setCheckoutMessage] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [stripeRedirectUrl, setStripeRedirectUrl] = useState<string | null>(null);

  // Enterprise API Keys (managed in the same unified hub)
  const [apiKeys, setApiKeys] = useState<ApiKeyPublicRecord[]>([]);
  const [keysLoading, setKeysLoading] = useState(false);
  const [newKeyName, setNewKeyName] = useState('tactical-feed-worker');
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['weather:read', 'osint:read']);
  const [freshToken, setFreshToken] = useState<string | null>(null);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [verifyOutput, setVerifyOutput] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setCustomerEmail(summary.customerEmail || 'operator@willandradar.local');
      setCycle(summary.billingCycle || 'monthly');
      if (summary.paymentMethod) {
        setPaymentBrand(summary.paymentMethod.brand);
        setPaymentLast4(summary.paymentMethod.last4);
        setExpMonth(String(summary.paymentMethod.expMonth));
        setExpYear(String(summary.paymentMethod.expYear));
      }
      setCheckoutError(null);
      setCheckoutMessage(null);
      setStripeRedirectUrl(null);
    }
  }, [open, summary]);

  const fetchKeys = async () => {
    setKeysLoading(true);
    try {
      const r = await fetch('/api/keys');
      if (r.ok) {
        const data = (await r.json()) as { keys?: ApiKeyPublicRecord[] };
        setApiKeys(data.keys ?? []);
      }
    } finally {
      setKeysLoading(false);
    }
  };

  useEffect(() => {
    if (open && section === 'keys') {
      fetchKeys();
    }
  }, [open, section]);

  if (!open) return null;

  const isEnterpriseUnlocked = summary.activePlan === 'enterprise';

  const handleConfirmCheckout = async (targetPlan: PlanTierId) => {
    setCheckoutBusy(true);
    setCheckoutError(null);
    setCheckoutMessage(null);
    setStripeRedirectUrl(null);

    try {
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetPlan,
          cycle,
          customerEmail,
          paymentBrand,
          paymentLast4,
          expMonth: Number(expMonth),
          expYear: Number(expYear),
          promoCode: promoCode.trim() || undefined,
        }),
      });
      const json = (await res.json()) as {
        mode?: 'stripe_redirect' | 'unified_gateway';
        checkoutUrl?: string;
        invoice?: { id: string; amountUsd: number };
        summary?: BillingSummary;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Checkout failed.');
      }
      if (json.summary) {
        onSummaryChange(json.summary);
      }
      if (json.mode === 'stripe_redirect' && json.checkoutUrl) {
        setStripeRedirectUrl(json.checkoutUrl);
        setCheckoutMessage('Stripe Checkout session ready. Continue below to complete payment.');
      } else {
        setCheckoutTarget(null);
        setCheckoutMessage(
          json.invoice
            ? `Subscription updated. Receipt ${json.invoice.id} recorded ($${json.invoice.amountUsd.toFixed(2)}).`
            : 'Plan switched to Scout.',
        );
      }
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Checkout error');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleUpdatePortal = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutBusy(true);
    setCheckoutError(null);
    setCheckoutMessage(null);
    try {
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_profile',
          customerEmail,
          paymentBrand,
          paymentLast4,
          expMonth: Number(expMonth),
          expYear: Number(expYear),
        }),
      });
      const json = (await res.json()) as { summary?: BillingSummary; error?: string };
      if (!res.ok || !json.summary) {
        throw new Error(json.error || 'Could not update billing profile.');
      }
      onSummaryChange(json.summary);
      setCheckoutMessage('Billing contact and payment summary saved.');
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleCancelSubscription = async () => {
    setCheckoutBusy(true);
    setCheckoutError(null);
    try {
      const res = await fetch('/api/billing/portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel_subscription' }),
      });
      const json = (await res.json()) as { summary?: BillingSummary; error?: string };
      if (!res.ok || !json.summary) {
        throw new Error(json.error || 'Cancellation failed.');
      }
      onSummaryChange(json.summary);
      setCheckoutMessage('Subscription reverted to Scout free tier.');
    } catch (err) {
      setCheckoutError(err instanceof Error ? err.message : 'Cancellation failed');
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleMintKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setKeyError(null);
    setFreshToken(null);
    setVerifyOutput(null);
    try {
      const r = await fetch('/api/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newKeyName,
          scopes: newKeyScopes,
        }),
      });
      const json = await r.json();
      if (!r.ok) throw new Error(json.error || 'Could not mint key');
      setFreshToken(json.rawToken);
      setApiKeys((prev) => [json.record, ...prev]);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Key generation failed');
    }
  };

  const handleRevokeKey = async (id: string) => {
    setKeyError(null);
    const r = await fetch(`/api/keys/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (r.ok) {
      const json = (await r.json()) as { record: ApiKeyPublicRecord };
      setApiKeys((prev) => prev.map((k) => (k.id === id ? json.record : k)));
    }
  };

  const handleVerifyFreshToken = async () => {
    if (!freshToken) return;
    setVerifyOutput('Testing live Bearer telemetry query...');
    try {
      const r = await fetch('/api/v1/telemetry', {
        headers: { Authorization: `Bearer ${freshToken}` },
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      setVerifyOutput(
        `200 OK · Key ${data.keyPrefix} · Requests: ${data.requestCount} · Model: ${data.weatherSummary?.model ?? 'N/A'}`,
      );
      fetchKeys();
    } catch (err) {
      setVerifyOutput(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  const selectedSpec = checkoutTarget
    ? summary.plans.find((p) => p.id === checkoutTarget) ?? null
    : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Unified Billing, Checkout and API Key Hub"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="hud-surface-elevated rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#142A1F] bg-[#040705]">
          <div>
            <h2 className="font-display text-base font-bold text-white">
              Unified Billing &amp; Entitlements Hub
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
              <span>
                Plan: <span className="text-emerald-300 font-semibold uppercase">{summary.activePlan}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular text-slate-300">
                AI {summary.usage.dailyAiTurns} / RECON {summary.usage.dailyReconRuns} today
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Gateway: {summary.stripeConfigured ? 'Stripe Live' : 'Built-In Unified Checkout'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close billing hub"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-[#0D1E16] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Section Tabs */}
        <div className="px-5 pt-3 border-b border-[#142A1F] bg-[#040806] flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-2">
            {(
              [
                { id: 'plans', label: 'Plans & Checkout', icon: <CreditCard className="w-3.5 h-3.5" /> },
                { id: 'invoices', label: 'Payment Method & Invoices', icon: <Receipt className="w-3.5 h-3.5" /> },
                { id: 'keys', label: 'Enterprise API Keys', icon: <Key className="w-3.5 h-3.5" /> },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`px-3 py-2 text-xs font-medium flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  section === item.id
                    ? 'border-emerald-400 text-emerald-300'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>

          {section === 'plans' && (
            <div className="flex items-center gap-1 p-1 bg-[#020504] border border-[#142A1F] rounded-lg mb-1.5 shrink-0">
              {(['monthly', 'annual'] as const).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCycle(c)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors ${
                    cycle === c ? 'bg-emerald-500 text-slate-950' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {c === 'monthly' ? 'Monthly' : 'Annual (-20%)'}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-5 space-y-5 text-xs">
          {gateReason && (
            <div className="border border-amber-500/40 bg-amber-500/10 rounded-lg px-4 py-3 text-amber-200 flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-amber-300">Upgrade Required</div>
                <div className="text-xs mt-0.5">{gateReason}</div>
              </div>
              {summary.activePlan === 'scout' && (
                <button
                  type="button"
                  onClick={() => {
                    setSection('plans');
                    setCheckoutTarget('pro');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold whitespace-nowrap shrink-0"
                >
                  Checkout Pro
                </button>
              )}
            </div>
          )}

          {checkoutMessage && (
            <div className="border border-emerald-500/40 bg-emerald-500/10 rounded-lg px-4 py-3 text-emerald-200 flex items-center justify-between gap-3">
              <span className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                {checkoutMessage}
              </span>
              {stripeRedirectUrl && (
                <a
                  href={stripeRedirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center gap-1.5 whitespace-nowrap"
                >
                  Open Stripe Checkout
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          )}

          {checkoutError && (
            <div className="border border-rose-500/40 bg-rose-500/10 rounded-lg px-4 py-2.5 text-rose-200">
              {checkoutError}
            </div>
          )}

          {/* SECTION 1: PLANS & UNIFIED CHECKOUT */}
          {section === 'plans' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {summary.plans.map((tier) => {
                  const isCurrent = summary.activePlan === tier.id;
                  const isTargeted = checkoutTarget === tier.id;
                  const priceLabel =
                    tier.monthlyUsd === 0
                      ? '$0 / mo'
                      : cycle === 'annual'
                        ? `$${Math.round(tier.annualUsd / 12)} / mo ($${tier.annualUsd}/yr)`
                        : `$${tier.monthlyUsd} / mo`;

                  return (
                    <div
                      key={tier.id}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                        isCurrent
                          ? 'bg-[#08150E] border-emerald-500/60'
                          : isTargeted
                            ? 'bg-[#07110C] border-amber-500/50'
                            : 'bg-[#040806] border-[#142A1F]'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-sm font-bold text-white">{tier.name}</span>
                          <span className="font-mono-tabular text-[11px] font-semibold text-amber-300">
                            {priceLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">{tier.tagline}</p>
                        <div className="text-[11px] font-mono-tabular text-emerald-300">
                          {tier.aiDailyLimit ? `${tier.aiDailyLimit} AI/day` : 'Unlimited AI'}
                          <span aria-hidden="true"> · </span>
                          {tier.reconDailyLimit ? `${tier.reconDailyLimit} RECON/day` : 'Unlimited RECON'}
                        </div>
                        <ul className="space-y-1 pt-2 border-t border-[#142A1F] text-[11px] text-slate-300">
                          {tier.highlights.map((h) => (
                            <li key={h} className="flex items-start gap-1.5">
                              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              <span>{h}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      {isCurrent ? (
                        <div className="w-full py-2 px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-center font-semibold">
                          Active Subscription
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (tier.id === 'scout') {
                              handleConfirmCheckout('scout');
                            } else {
                              setCheckoutTarget(tier.id);
                            }
                          }}
                          className="w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold transition-colors"
                        >
                          {tier.id === 'scout' ? 'Switch to Scout ($0)' : `Select ${tier.name}`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Single Inline Unified Checkout Form */}
              {selectedSpec && selectedSpec.id !== 'scout' && (
                <div className="border border-emerald-500/40 rounded-xl p-5 bg-[#040907] space-y-4">
                  <div className="flex items-center justify-between gap-3 border-b border-[#142A1F] pb-3">
                    <div>
                      <div className="font-display text-sm font-bold text-white">
                        Complete Checkout · {selectedSpec.name} ({cycle})
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {summary.stripeConfigured
                          ? 'Redirects to hosted Stripe Checkout for payment capture.'
                          : 'Unified Billing Gateway records summary metadata only—never full card numbers or CVV.'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCheckoutTarget(null)}
                      className="text-slate-400 hover:text-white text-xs"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        Billing Receipt Email
                      </label>
                      <input
                        type="email"
                        value={customerEmail}
                        onChange={(e) => setCustomerEmail(e.target.value)}
                        className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-3 py-2 text-xs text-white outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">
                        Promo Code (Optional · e.g. OSIRIS20)
                      </label>
                      <input
                        type="text"
                        value={promoCode}
                        onChange={(e) => setPromoCode(e.target.value)}
                        placeholder="OSIRIS20"
                        className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-3 py-2 text-xs font-mono-tabular uppercase text-white outline-none"
                      />
                    </div>
                  </div>

                  {!summary.stripeConfigured && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Method Type</label>
                        <select
                          value={paymentBrand}
                          onChange={(e) =>
                            setPaymentBrand(e.target.value as 'Visa' | 'Mastercard' | 'Amex' | 'Invoice')
                          }
                          className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-2.5 py-2 text-xs text-white outline-none"
                        >
                          <option value="Visa">Visa</option>
                          <option value="Mastercard">Mastercard</option>
                          <option value="Amex">Amex</option>
                          <option value="Invoice">Invoice</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Last 4 Digits</label>
                        <input
                          type="text"
                          maxLength={4}
                          value={paymentLast4}
                          onChange={(e) => setPaymentLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-3 py-2 text-xs font-mono-tabular text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Exp Month</label>
                        <input
                          type="number"
                          min={1}
                          max={12}
                          value={expMonth}
                          onChange={(e) => setExpMonth(e.target.value)}
                          className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-3 py-2 text-xs font-mono-tabular text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">Exp Year</label>
                        <input
                          type="number"
                          min={2025}
                          max={2040}
                          value={expYear}
                          onChange={(e) => setExpYear(e.target.value)}
                          className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-3 py-2 text-xs font-mono-tabular text-white outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-[#142A1F]">
                    <div className="text-[11px] text-slate-300 font-mono-tabular">
                      Total due:{' '}
                      <span className="text-emerald-300 font-semibold">
                        ${cycle === 'annual' ? selectedSpec.annualUsd : selectedSpec.monthlyUsd}.00 /{' '}
                        {cycle === 'annual' ? 'year' : 'month'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={() => handleConfirmCheckout(selectedSpec.id)}
                      className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold"
                    >
                      {checkoutBusy ? 'Processing...' : `Pay & Activate ${selectedSpec.name}`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 2: PAYMENT METHOD & INVOICE LEDGER */}
          {section === 'invoices' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <form
                onSubmit={handleUpdatePortal}
                className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3 h-fit"
              >
                <div className="font-medium text-white">Billing Profile &amp; Method Summary</div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Billing Email</label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-3 py-2 text-xs text-white outline-none"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Brand</label>
                    <select
                      value={paymentBrand}
                      onChange={(e) =>
                        setPaymentBrand(e.target.value as 'Visa' | 'Mastercard' | 'Amex' | 'Invoice')
                      }
                      className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-2 py-2 text-xs text-white outline-none"
                    >
                      <option value="Visa">Visa</option>
                      <option value="Mastercard">Mastercard</option>
                      <option value="Amex">Amex</option>
                      <option value="Invoice">Invoice</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Last 4</label>
                    <input
                      type="text"
                      maxLength={4}
                      value={paymentLast4}
                      onChange={(e) => setPaymentLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-white outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Exp</label>
                    <input
                      type="number"
                      min={2025}
                      max={2040}
                      value={expYear}
                      onChange={(e) => setExpYear(e.target.value)}
                      className="w-full bg-[#020403] border border-[#1C3B2B] rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-white outline-none"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2">
                  <button
                    type="submit"
                    disabled={checkoutBusy}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold"
                  >
                    Save Billing Details
                  </button>
                  {summary.activePlan !== 'scout' && (
                    <button
                      type="button"
                      disabled={checkoutBusy}
                      onClick={handleCancelSubscription}
                      className="px-3 py-2 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10"
                    >
                      Downgrade to Scout
                    </button>
                  )}
                </div>
              </form>

              <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
                <div className="font-medium text-white">Transaction &amp; Invoice Ledger</div>
                {summary.invoices.length === 0 ? (
                  <div className="text-slate-500 py-4 text-center">
                    No paid transactions recorded yet on Scout free tier.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto thin-scroll">
                    {summary.invoices.map((inv) => (
                      <div
                        key={inv.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#020403] border border-[#142A1F]"
                      >
                        <div className="min-w-0">
                          <div className="text-slate-200 font-medium uppercase">
                            {inv.plan} · {inv.cycle}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-400">
                            {inv.id} · {inv.methodSummary} · {inv.createdAt.slice(0, 10)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-tabular text-emerald-300 font-semibold">
                            ${inv.amountUsd.toFixed(2)}
                          </div>
                          <div className="text-[10px] text-slate-400 uppercase">{inv.status}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 3: PROGRAMMABLE ENTERPRISE API KEYS */}
          {section === 'keys' && (
            <div className="border border-[#142A1F] rounded-xl p-4 bg-[#040806] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-white">Programmable Telemetry API Keys</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Authenticates requests to <code className="text-emerald-300">/api/v1/telemetry</code> via Bearer token (SHA-256 hashed at rest).
                  </div>
                </div>
                <button
                  type="button"
                  onClick={fetchKeys}
                  disabled={keysLoading}
                  className="p-1.5 rounded-lg border border-[#142A1F] text-slate-400 hover:text-white"
                  title="Refresh key ledger"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${keysLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>

              {!isEnterpriseUnlocked ? (
                <div className="p-3 rounded-lg bg-[#08120D] border border-amber-500/35 flex items-center justify-between gap-3">
                  <span className="text-amber-200">
                    REST API key minting requires an active <strong>Command Enterprise</strong> subscription.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setSection('plans');
                      setCheckoutTarget('enterprise');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold whitespace-nowrap shrink-0"
                  >
                    Checkout Enterprise
                  </button>
                </div>
              ) : (
                <>
                  <form onSubmit={handleMintKey} className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      placeholder="Key label (e.g. storm-monitor-prod)"
                      className="flex-1 min-w-[180px] bg-[#030605] border border-[#1C3B2B] rounded-lg px-3 py-2 text-xs font-mono-tabular text-white outline-none"
                    />
                    <div className="flex items-center gap-2 text-[11px]">
                      {(['weather:read', 'osint:read', 'recon:read'] as const).map((sc) => (
                        <label key={sc} className="flex items-center gap-1 text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newKeyScopes.includes(sc)}
                            onChange={(e) =>
                              setNewKeyScopes((prev) =>
                                e.target.checked ? [...prev, sc] : prev.filter((x) => x !== sc),
                              )
                            }
                            className="accent-emerald-500"
                          />
                          <span className="font-mono-tabular">{sc}</span>
                        </label>
                      ))}
                    </div>
                    <button
                      type="submit"
                      className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold whitespace-nowrap"
                    >
                      Mint API Key
                    </button>
                  </form>

                  {keyError && <div className="text-rose-400 text-[11px]">{keyError}</div>}

                  {freshToken && (
                    <div className="p-3 rounded-lg border border-emerald-500/45 bg-emerald-500/10 space-y-2">
                      <div className="flex items-center justify-between text-emerald-300 font-medium">
                        <span>Copy this key now—it is shown only once:</span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleVerifyFreshToken}
                            className="px-2 py-1 rounded bg-amber-500/20 border border-amber-500/40 text-amber-200 text-[11px]"
                          >
                            Verify Live
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(freshToken).catch(() => {});
                              setCopiedToken(true);
                              window.setTimeout(() => setCopiedToken(false), 1600);
                            }}
                            className="px-2 py-1 rounded bg-[#08120D] border border-[#1C3B2B] text-white text-[11px] flex items-center gap-1"
                          >
                            {copiedToken ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                            {copiedToken ? 'Copied' : 'Copy Token'}
                          </button>
                        </div>
                      </div>
                      <div className="font-mono-tabular text-[11px] text-white break-all bg-[#030605] p-2 rounded border border-[#142A1F]">
                        {freshToken}
                      </div>
                      {verifyOutput && (
                        <div className="font-mono-tabular text-[11px] text-amber-300">{verifyOutput}</div>
                      )}
                    </div>
                  )}

                  <div className="space-y-1.5">
                    {apiKeys.length === 0 ? (
                      <div className="text-slate-500 py-2">No active API keys minted yet.</div>
                    ) : (
                      apiKeys.map((k) => (
                        <div
                          key={k.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#030605] border border-[#142A1F]"
                        >
                          <div className="min-w-0">
                            <div className="text-slate-200 font-medium truncate">
                              {k.name}
                              {k.revoked && (
                                <span className="ml-2 text-rose-400 font-mono-tabular text-[10px]">
                                  REVOKED
                                </span>
                              )}
                            </div>
                            <div className="font-mono-tabular text-[11px] text-slate-400">
                              {k.prefix} · {k.scopes.join(', ')} · {k.requestCount} calls
                            </div>
                          </div>
                          {!k.revoked && (
                            <button
                              type="button"
                              onClick={() => handleRevokeKey(k.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-[#0D1E16]"
                              title="Revoke API key"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
