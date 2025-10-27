// ✅ Copy-Paste API — api/prefill.ts
// Vercel serverless (Next.js API routes style). Also works as a simple Node handler.
import type { VercelRequest, VercelResponse } from "@vercel/node";

const FMP_BASE = "https://financialmodelingprep.com/api/v3"; // legacy base kept for broad compat
const KEY = process.env.FMP_API_KEY || "qRSQ50GMDqqae3Hv5UNUsVdD1uXks8FU";

async function j(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`FMP ${r.status} for ${url}`);
  return r.json();
}

// pick first row safely
function first<T>(arr: any, fallback: T): T {
  if (Array.isArray(arr) && arr.length) return arr[0] as T;
  return fallback;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    if (!KEY) return res.status(500).json({ error: "Missing FMP_API_KEY" });

    const ticker = String(req.query.ticker || "").toUpperCase(); // e.g., AAPL or ULVR.L
    const market = String(req.query.market || "US");

    // Endpoints we’ll try:
    // - ratios TTM (PE, PS, PB, PEG)
    // - income statement TTM (revenue, gross profit, operating income)
    // - cash flow TTM (freeCashFlow)
    // - balance sheet TTM (current assets, current liabilities, cash, total debt)
    // Some of these may require paid plans; we guard with try/catch per request.

    const [ratios, incomeTTM, cfTTM, bsTTM] = await Promise.all([
      j(`${FMP_BASE}/ratios-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
      j(`${FMP_BASE}/income-statement-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
      j(`${FMP_BASE}/cash-flow-statement-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
      j(`${FMP_BASE}/balance-sheet-statement-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
    ]);

    const r0 = first<any>(ratios, {}) || {};
    const i0 = first<any>(incomeTTM, {}) || {};
    const c0 = first<any>(cfTTM, {}) || {};
    const b0 = first<any>(bsTTM, {}) || {};

    // Map to your model
    // Financials
    const revenue = i0.revenueTTM ?? i0.revenue;
    const grossProfit = i0.grossProfitTTM ?? i0.grossProfit;
    const ebit = i0.operatingIncomeTTM ?? i0.operatingIncome ?? i0.ebit ?? undefined; // closest proxy
    const fcf = c0.freeCashFlowTTM ?? c0.freeCashFlow;
    const currentAssets = b0.totalCurrentAssetsTTM ?? b0.totalCurrentAssets;
    const currentLiabilities = b0.totalCurrentLiabilitiesTTM ?? b0.totalCurrentLiabilities;
    const cash = b0.cashAndCashEquivalentsTTM ?? b0.cashAndCashEquivalents;
    const debt = (b0.shortTermDebtTTM ?? 0) + (b0.longTermDebtTTM ?? 0) || b0.totalDebtTTM || b0.totalDebt;

    // Valuation
    const pe = r0.peRatioTTM ?? r0.priceEarningsRatioTTM ?? r0.priceEarningsRatio;
    const ps = r0.priceToSalesRatioTTM ?? r0.priceToSalesTTM;
    const pb = r0.priceToBookRatioTTM ?? r0.priceToBookTTM;
    const peg = r0.pegRatioTTM ?? r0.pegRatio;

    const fin: any = {};
    if (isFiniteNumber(revenue)) fin.revenue = roundNum(revenue, 3);
    if (isFiniteNumber(grossProfit)) fin.grossProfit = roundNum(grossProfit, 3);
    if (isFiniteNumber(ebit)) fin.ebit = roundNum(ebit, 3);
    if (isFiniteNumber(fcf)) fin.fcf = roundNum(fcf, 3);
    if (isFiniteNumber(currentAssets)) fin.currentAssets = roundNum(currentAssets, 3);
    if (isFiniteNumber(currentLiabilities)) fin.currentLiabilities = roundNum(currentLiabilities, 3);
    if (isFiniteNumber(cash)) fin.cash = roundNum(cash, 3);
    if (isFiniteNumber(debt)) fin.debt = roundNum(debt, 3);

    const val: any = {};
    if (isFiniteNumber(pe)) val.pe = Number(pe.toFixed(2));
    if (isFiniteNumber(ps)) val.ps = Number(ps.toFixed(2));
    if (isFiniteNumber(pb)) val.pb = Number(pb.toFixed(2));
    if (isFiniteNumber(peg)) val.peg = Number(peg.toFixed(2));

    return res.status(200).json({ fin, val, market, ticker });
  } catch (e: any) {
    return res.status(500).json({ error: e?.message || "Prefill error" });
  }
}

function isFiniteNumber(x: any): x is number { return typeof x === "number" && Number.isFinite(x); }
function roundNum(n: number, digits = 0) {
  const p = Math.pow(10, digits);
  return Math.round(n * p) / p;
}