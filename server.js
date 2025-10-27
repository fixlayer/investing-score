require("dotenv").config();
// ✅ Local API for Prefill — server.js (CommonJS, works on Node 18+)
const express = require("express");

const app = express();
const PORT = process.env.PORT || 8787;

const FMP_BASE = "https://financialmodelingprep.com/api/v3";
//const KEY = process.env.FMP_API_KEY || ""; // <-- set this env var before starting
const KEY = "qRSQ50GMDqqae3Hv5UNUsVdD1uXks8FU";  // temporary hard-coded key for local testing

async function j(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`FMP ${r.status} for ${url}`);
  return r.json();
}
function first(arr, fb) { return Array.isArray(arr) && arr.length ? arr[0] : fb; }
function isFiniteNumber(x){ return typeof x === "number" && Number.isFinite(x); }
function roundNum(n, d=0){ const p=Math.pow(10,d); return Math.round(n*p)/p; }

app.get("/api/prefill", async (req, res) => {
  try {
    if (!KEY) return res.status(500).json({ error: "Missing FMP_API_KEY" });

    const ticker = String(req.query.ticker || "").toUpperCase(); // e.g. AAPL or ULVR.L

    // Pull data in parallel (some endpoints may require a paid plan; we guard each)
    const [ratios, incomeTTM, cfTTM, bsTTM] = await Promise.all([
      j(`${FMP_BASE}/ratios-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
      j(`${FMP_BASE}/income-statement-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
      j(`${FMP_BASE}/cash-flow-statement-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
      j(`${FMP_BASE}/balance-sheet-statement-ttm/${ticker}?apikey=${KEY}`).catch(() => null),
    ]);

    const r0 = first(ratios, {}) || {};
    const i0 = first(incomeTTM, {}) || {};
    const c0 = first(cfTTM, {}) || {};
    const b0 = first(bsTTM, {}) || {};

    // Map to your app model
    const revenue = i0.revenueTTM ?? i0.revenue;
    const grossProfit = i0.grossProfitTTM ?? i0.grossProfit;
    const ebit = i0.operatingIncomeTTM ?? i0.operatingIncome ?? i0.ebit;
    const fcf = c0.freeCashFlowTTM ?? c0.freeCashFlow;
    const currentAssets = b0.totalCurrentAssetsTTM ?? b0.totalCurrentAssets;
    const currentLiabilities = b0.totalCurrentLiabilitiesTTM ?? b0.totalCurrentLiabilities;
    const cash = b0.cashAndCashEquivalentsTTM ?? b0.cashAndCashEquivalents;
    const debt = (b0.shortTermDebtTTM ?? 0) + (b0.longTermDebtTTM ?? 0) || b0.totalDebtTTM || b0.totalDebt;

    const pe = r0.peRatioTTM ?? r0.priceEarningsRatioTTM ?? r0.priceEarningsRatio;
    const ps = r0.priceToSalesRatioTTM ?? r0.priceToSalesTTM;
    const pb = r0.priceToBookRatioTTM ?? r0.priceToBookTTM;
    const peg = r0.pegRatioTTM ?? r0.pegRatio;

    const fin = {};
    if (isFiniteNumber(revenue)) fin.revenue = roundNum(revenue, 3);
    if (isFiniteNumber(grossProfit)) fin.grossProfit = roundNum(grossProfit, 3);
    if (isFiniteNumber(ebit)) fin.ebit = roundNum(ebit, 3);
    if (isFiniteNumber(fcf)) fin.fcf = roundNum(fcf, 3);
    if (isFiniteNumber(currentAssets)) fin.currentAssets = roundNum(currentAssets, 3);
    if (isFiniteNumber(currentLiabilities)) fin.currentLiabilities = roundNum(currentLiabilities, 3);
    if (isFiniteNumber(cash)) fin.cash = roundNum(cash, 3);
    if (isFiniteNumber(debt)) fin.debt = roundNum(debt, 3);

    const val = {};
    if (isFiniteNumber(pe)) val.pe = Number(pe.toFixed(2));
    if (isFiniteNumber(ps)) val.ps = Number(ps.toFixed(2));
    if (isFiniteNumber(pb)) val.pb = Number(pb.toFixed(2));
    if (isFiniteNumber(peg)) val.peg = Number(peg.toFixed(2));

    res.json({ fin, val, ticker });
  } catch (e) {
    res.status(500).json({ error: e?.message || "Prefill error" });
  }
});

app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));