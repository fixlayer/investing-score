// ✅ Copy-Paste App v0.4 — src/App.tsx
// + Market dropdown (US / LSE)
// + Prefill from API (calls /api/prefill?ticker=...&market=...)
// Keeps per-company profiles, weights, peers, autosave.

import React, { useEffect, useMemo, useState } from "react";

/** TYPES **/
type Company = { name: string; ticker: string; sector: string };
type Moat = { stickiness: number; switchingCosts: number; uniqueData: number; valueProp: number; brandLoyalty: number; entrantThreat: number; substituteThreat: number; };
type Quality = { management: number; missionClarity: number; capitalAllocation: number; optionality: number; };
type Fin = { revenue: number; grossProfit: number; ebit: number; fcf: number; currentAssets: number; currentLiabilities: number; investedCapital: number; cash: number; debt: number; };
type Val = { pe: number; ps: number; pb: number; peg: number; };
type Tech = { alignment: number; };
type Profile = { moat: Moat; quality: Quality; fin: Fin; val: Val; tech: Tech; };

type Market = "US" | "LSE";

/** CONSTANTS **/
const STORAGE_KEY = "investingScore_v04";
const DEFAULT_WEIGHTS = { productsAndMoat: 30, companyQuality: 20, financialStrength: 30, valuation: 15, technicalMacro: 5 };
const DEFAULT_COMPANIES: Company[] = [
  { name: "Apple Inc.", ticker: "AAPL", sector: "Technology" },
  { name: "Microsoft Corp.", ticker: "MSFT", sector: "Technology" },
  { name: "Unilever PLC", ticker: "ULVR", sector: "Consumer Staples" },
];

function defaultProfile(): Profile {
  return {
    moat: { stickiness: 3, switchingCosts: 3, uniqueData: 3, valueProp: 3, brandLoyalty: 3, entrantThreat: 3, substituteThreat: 3 },
    quality: { management: 3, missionClarity: 3, capitalAllocation: 3, optionality: 3 },
    fin: { revenue: 100, grossProfit: 40, ebit: 20, fcf: 15, currentAssets: 80, currentLiabilities: 60, investedCapital: 100, cash: 30, debt: 10 },
    val: { pe: 22, ps: 6, pb: 8, peg: 1.6 },
    tech: { alignment: 3 },
  };
}

/** SECTOR THRESHOLDS (same as before, trimmed) **/
const SECTOR_THRESHOLDS: Record<string, any> = {
  Technology: {
    grossMargin: [{ min: 0.7, score: 100 }, { min: 0.55, score: 85 }, { min: 0.4, score: 70 }, { min: 0.25, score: 50 }, { min: 0, score: 30 }],
    ebitMargin:   [{ min: 0.25, score: 100 }, { min: 0.15, score: 80 }, { min: 0.08, score: 60 }, { min: 0.03, score: 40 }, { min: -1, score: 20 }],
  },
  "Consumer Staples": {
    grossMargin: [{ min: 0.45, score: 100 }, { min: 0.35, score: 85 }, { min: 0.25, score: 70 }, { min: 0.15, score: 50 }, { min: 0, score: 30 }],
    ebitMargin:   [{ min: 0.18, score: 100 }, { min: 0.12, score: 80 }, { min: 0.07, score: 60 }, { min: 0.03, score: 40 }, { min: -1, score: 20 }],
  },
};
const BASE_THRESHOLDS = {
  grossMargin: [{ min: 0.6, score: 100 }, { min: 0.4, score: 80 }, { min: 0.25, score: 60 }, { min: 0.15, score: 40 }, { min: 0, score: 20 }],
  ebitMargin:   [{ min: 0.25, score: 100 }, { min: 0.15, score: 80 }, { min: 0.08, score: 60 }, { min: 0.03, score: 40 }, { min: -1, score: 20 }],
  roce:         [{ min: 0.2, score: 100 }, { min: 0.12, score: 80 }, { min: 0.07, score: 60 }, { min: 0.03, score: 40 }, { min: -1, score: 20 }],
  netDebtToFCF: [{ max: 0, score: 100 }, { max: 1, score: 90 }, { max: 2, score: 75 }, { max: 4, score: 55 }, { max: 8, score: 35 }, { max: Infinity, score: 20 }],
  currentRatio: [{ min: 2.0, score: 100 }, { min: 1.5, score: 85 }, { min: 1.2, score: 70 }, { min: 1.0, score: 55 }, { min: 0, score: 30 }],
  fcfMargin:    [{ min: 0.2, score: 100 }, { min: 0.12, score: 85 }, { min: 0.06, score: 70 }, { min: 0.02, score: 50 }, { min: -1, score: 30 }],
  valuation: {
    pe:  [{ max: 12, score: 100 }, { max: 18, score: 85 }, { max: 25, score: 70 }, { max: 40, score: 50 }, { max: Infinity, score: 35 }],
    ps:  [{ max: 2, score: 100 }, { max: 4, score: 85 }, { max: 8, score: 65 }, { max: 15, score: 45 }, { max: Infinity, score: 30 }],
    pb:  [{ max: 2, score: 100 }, { max: 4, score: 80 }, { max: 8, score: 60 }, { max: Infinity, score: 40 }],
    peg: [{ band: [0.7, 1.3], score: 100 }, { band: [0.5, 1.7], score: 80 }, { band: [0.3, 2.2], score: 60 }, { band: [0.0, 3.0], score: 45 }, { band: [0.0, Infinity], score: 30 }],
  },
  missingPenaltyPct: 0.1,
};
const VERDICTS = [
  { min: 80, label: "Investable (pending price & timing)" },
  { min: 60, label: "Watchlist – needs catalysts" },
  { min: 40, label: "Speculative / Sector pick" },
  { min: 0,  label: "Avoid for now" },
];

/** HELPERS **/
function bandedScoreFromMin(bands: { min: number; score: number }[], value?: number) {
  if (value === undefined || value === null || Number.isNaN(value)) return null;
  for (let i = 0; i < bands.length; i++) if (value >= bands[i].min) return bands[i].score;
  return bands[bands.length - 1]?.score ?? 0;
}
function bandedScoreFromMax(bands: { max: number; score: number }[], value?: number) {
  if (value === undefined || value === null || Number.isNaN(value)) return null;
  for (let i = 0; i < bands.length; i++) if (value <= bands[i].max) return bands[i].score;
  return bands[bands.length - 1]?.score ?? 0;
}
function bandedScoreFromPeg(bands: { band: [number, number]; score: number }[], value?: number) {
  if (value === undefined || value === null || Number.isNaN(value)) return null;
  for (let i = 0; i < bands.length; i++) { const b = bands[i]; if (value >= b.band[0] && value <= b.band[1]) return b.score; }
  return bands[bands.length - 1]?.score ?? 0;
}
function pct(n?: number, d?: number) { if (n === undefined || d === undefined || d === 0) return undefined; return n / d; }
function toPctStr(v?: number) { if (v === undefined || v === null || Number.isNaN(v)) return "–"; return `${(v * 100).toFixed(1)}%`; }
function exportCSV(filename: string, rows: string[][]) {
  const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}
function labelForKey(k: string) {
  switch (k) { case "productsAndMoat": return "Products & Moat"; case "companyQuality": return "Company Quality"; case "financialStrength": return "Financial Strength"; case "valuation": return "Valuation"; case "technicalMacro": return "Technical/Macro"; default: return k; }
}
function symbolForMarket(rawTicker: string, market: Market) {
  const t = rawTicker.trim().toUpperCase();
  if (market === "LSE") return t.endsWith(".L") ? t : `${t}.L`; // LSE uses .L suffix per FMP symbol list
  return t; // US
}

/** UI bits **/
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <div style={{ border: "1px solid #ddd", borderRadius: 12, padding: 16 }}><h3 style={{ marginTop: 0 }}>{title}</h3>{children}</div>;
}
function RangeRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div style={{ margin: "10px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span>{label}</span><span style={{ color: "#666" }}>{value}</span></div>
      <input type="range" min={1} max={5} step={1} value={value} onChange={(e) => onChange(Number(e.target.value))} style={{ width: "100%" }} />
    </div>
  );
}
function Th({ children }: { children: React.ReactNode }) { return <th style={{ textAlign: "left", padding: 8, background: "#fafafa", borderBottom: "1px solid #eee" }}>{children}</th>; }
function Td({ children }: { children: React.ReactNode }) { return <td style={{ padding: 8 }}>{children}</td>; }

/** MAIN APP **/
export default function App() {
  // Global state
  const [companies, setCompanies] = useState<Company[]>(DEFAULT_COMPANIES);
  const [companyTicker, setCompanyTicker] = useState("AAPL");
  const [market, setMarket] = useState<Market>("US"); // NEW
  const [weights, setWeights] = useState({ ...DEFAULT_WEIGHTS });
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [peers, setPeers] = useState<any[]>([]);

  // Load/save
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const s = JSON.parse(raw);
      if (s.companies) setCompanies(s.companies);
      if (s.companyTicker) setCompanyTicker(s.companyTicker);
      if (s.market) setMarket(s.market);
      if (s.weights) setWeights(s.weights);
      if (s.profiles) setProfiles(s.profiles);
      if (s.peers) setPeers(s.peers);
    } catch {}
  }, []);
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ companies, companyTicker, market, weights, profiles, peers }));
  }, [companies, companyTicker, market, weights, profiles, peers]);

  // Ensure profile for selected company
  useEffect(() => {
    setProfiles(prev => prev[companyTicker] ? prev : ({ ...prev, [companyTicker]: defaultProfile() }));
  }, [companyTicker]);

  const company = useMemo(() => companies.find(c => c.ticker === companyTicker) || companies[0], [companies, companyTicker]);
  const profile: Profile = profiles[companyTicker] || defaultProfile();

  // Normalised weights
  const weightsSum = (weights.productsAndMoat + weights.companyQuality + weights.financialStrength + weights.valuation + weights.technicalMacro) || 1;
  const norm = {
    productsAndMoat: (weights.productsAndMoat / weightsSum) * 100,
    companyQuality: (weights.companyQuality / weightsSum) * 100,
    financialStrength: (weights.financialStrength / weightsSum) * 100,
    valuation: (weights.valuation / weightsSum) * 100,
    technicalMacro: (weights.technicalMacro / weightsSum) * 100,
  };

  // Update helpers
  const updateProfile = (patch: Partial<Profile>) => setProfiles(prev => ({ ...prev, [companyTicker]: { ...prev[companyTicker], ...patch } as Profile }));
  const onMoatChange = (k: keyof Moat, v: number) => updateProfile({ moat: { ...profile.moat, [k]: v } });
  const onQualityChange = (k: keyof Quality, v: number) => updateProfile({ quality: { ...profile.quality, [k]: v } });
  const onFinChange = (k: keyof Fin, v: number) => updateProfile({ fin: { ...profile.fin, [k]: v } });
  const onValChange = (k: keyof Val, v: number) => updateProfile({ val: { ...profile.val, [k]: v } });
  const onTechChange = (v: number) => updateProfile({ tech: { alignment: v } });

  // Ratios
  const ratios = useMemo(() => {
    const f = profile.fin;
    const grossMargin = pct(f.grossProfit, f.revenue);
    const ebitMargin = pct(f.ebit, f.revenue);
    const fcfMargin = pct(f.fcf, f.revenue);
    const currentRatio = pct(f.currentAssets, f.currentLiabilities);
    const roce = pct(f.ebit, f.investedCapital);
    const netDebt = (f.debt ?? 0) - (f.cash ?? 0);
    const netDebtToFCF = f.fcf ? netDebt / f.fcf : undefined;
    return { grossMargin, ebitMargin, fcfMargin, currentRatio, roce, netDebtToFCF };
  }, [profile.fin]);

  // Thresholds by sector
  const thresholds = useMemo(() => {
    const sector = company ? company.sector : "";
    const sectorPreset = SECTOR_THRESHOLDS[sector] || {};
    return {
      ...BASE_THRESHOLDS,
      grossMargin: sectorPreset.grossMargin || BASE_THRESHOLDS.grossMargin,
      ebitMargin: sectorPreset.ebitMargin || BASE_THRESHOLDS.ebitMargin,
    };
  }, [company]);

  // Scores
  const map: Record<number, number> = { 1: 20, 2: 40, 3: 60, 4: 80, 5: 100 };
  const moatScore = useMemo(() => {
    const m = profile.moat;
    return ((map[m.stickiness] + map[m.switchingCosts] + map[m.uniqueData] + map[m.valueProp] + map[m.brandLoyalty] + (120 - map[m.entrantThreat]) + (120 - map[m.substituteThreat])) / 7);
  }, [profile.moat]);
  const companyQualityScore = useMemo(() => {
    const q = profile.quality; return (map[q.management] + map[q.missionClarity] + map[q.capitalAllocation] + map[q.optionality]) / 4;
  }, [profile.quality]);
  const financialStrengthScore = useMemo(() => {
    const t = thresholds; const r = ratios;
    const scores = [
      bandedScoreFromMin(t.grossMargin, r.grossMargin),
      bandedScoreFromMin(t.ebitMargin, r.ebitMargin),
      bandedScoreFromMin(t.roce, r.roce),
      bandedScoreFromMax(t.netDebtToFCF, r.netDebtToFCF),
      bandedScoreFromMin(t.currentRatio, r.currentRatio),
      bandedScoreFromMin(t.fcfMargin, r.fcfMargin),
    ];
    const present = scores.filter((s): s is number => s !== null);
    const missing = scores.length - present.length;
    const avg = present.length ? present.reduce((a, b) => a + b, 0) / present.length : 0;
    const penalty = missing > 0 ? avg * BASE_THRESHOLDS.missingPenaltyPct : 0;
    return Math.max(0, avg - penalty);
  }, [ratios, thresholds]);
  const valuationScore = useMemo(() => {
    const v = BASE_THRESHOLDS.valuation;
    const s = [
      bandedScoreFromMax(v.pe, profile.val.pe),
      bandedScoreFromMax(v.ps, profile.val.ps),
      bandedScoreFromMax(v.pb, profile.val.pb),
      bandedScoreFromPeg(v.peg, profile.val.peg),
    ].filter((x): x is number => x !== null);
    const avg = s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
    const minVal = s.length ? Math.min.apply(null, s as any) : 0;
    return 0.9 * avg + 0.1 * Math.min(minVal, 100);
  }, [profile.val]);
  const technicalMacroScore = useMemo(() => map[profile.tech.alignment], [profile.tech.alignment]);

  const parts = useMemo(() => ([
    { key: "Products & Moat", score: moatScore, weight: norm.productsAndMoat },
    { key: "Company Quality", score: companyQualityScore, weight: norm.companyQuality },
    { key: "Financial Strength", score: financialStrengthScore, weight: norm.financialStrength },
    { key: "Valuation", score: valuationScore, weight: norm.valuation },
    { key: "Technical/Macro", score: technicalMacroScore, weight: norm.technicalMacro },
  ]), [moatScore, companyQualityScore, financialStrengthScore, valuationScore, technicalMacroScore, norm]);

  const totalScore = Math.round(parts.reduce((acc, p) => acc + (p.score * p.weight) / 100, 0));
  const verdict = (() => {
    for (let i = 0; i < VERDICTS.length; i++) if (totalScore >= VERDICTS[i].min) return VERDICTS[i]; 
    return VERDICTS[VERDICTS.length - 1];
  })();

  // Actions
  const saveSnapshotToPeers = () => {
    const snap = { name: company.name, ticker: company.ticker, sector: company.sector, score: totalScore, parts, time: new Date().toISOString() };
    setPeers(prev => { const filtered = prev.filter((p: any) => p.ticker !== company.ticker); return [...filtered, snap].sort((a, b) => b.score - a.score); });
  };
  async function prefillFromAPI() {
    try {
      const symbol = symbolForMarket(company.ticker, market);
      const res = await fetch(`/api/prefill?ticker=${encodeURIComponent(symbol)}&market=${market}`);
      if (!res.ok) throw new Error(`Prefill failed (${res.status})`);
      const data = await res.json();
      // data: { fin: {...}, val: {...} }
      if (data.fin) updateProfile({ fin: { ...profile.fin, ...data.fin } });
      if (data.val) updateProfile({ val: { ...profile.val, ...data.val } });
      alert("Prefill complete. Review the numbers, tweak if needed, then Save to Peers.");
    } catch (e: any) {
      alert(e?.message || "Prefill failed");
    }
  }

  // RENDER
  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: 16, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Investing Score — v0.4 (API Prefill + Markets)</h1>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <label style={{ fontSize: 12 }}>Market</label>
          <select value={market} onChange={(e) => setMarket(e.target.value as Market)} style={{ padding: 6 }}>
            <option value="US">US (NYSE/Nasdaq)</option>
            <option value="LSE">LSE (FTSE)</option>
          </select>
          <button onClick={prefillFromAPI}>Prefill from API</button>
          <button onClick={() => {
            const state = { companies, companyTicker, market, weights, profiles, peers };
            const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob); const a = document.createElement("a");
            a.href = url; a.download = "investing_state.json"; a.click(); URL.revokeObjectURL(url);
          }}>Export JSON</button>
        </div>
      </header>

      {/* Company & Score */}
      <section style={{ border: "1px solid #ddd", borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 16 }}>
          <div>
            <label style={{ fontSize: 12 }}>Company</label>
            <select style={{ width: "100%", padding: 8, marginTop: 6 }} value={companyTicker} onChange={(e) => setCompanyTicker(e.target.value)}>
              {companies.map(c => <option key={c.ticker} value={c.ticker}>{c.name} ({c.ticker})</option>)}
            </select>
            <div style={{ fontSize: 12, color: "#666", marginTop: 6 }}>Sector: {company?.sector}</div>

            {/* Add / Remove company */}
            <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
              <CompanyForm onAdd={(c) => {
                setCompanies(prev => (prev.some(p => p.ticker === c.ticker) ? prev : [...prev, c]));
                setCompanyTicker(c.ticker);
              }} />
              <button onClick={() => {
                const current = companyTicker;
                setCompanies(prev => prev.filter(c => c.ticker !== current));
                setPeers(prev => prev.filter((p:any) => p.ticker !== current));
                setProfiles(prev => { const { [current]: _omit, ...rest } = prev as any; return rest; });
                const fallback = companies.find(c => c.ticker !== current) || DEFAULT_COMPANIES[0];
                setCompanyTicker(fallback ? fallback.ticker : "");
              }} disabled={!company}>Remove current</button>
            </div>

            {/* Weights editor */}
            <div style={{ marginTop: 14, borderTop: "1px solid #eee", paddingTop: 12 }}>
              <h4 style={{ margin: "0 0 6px 0" }}>Weights (sum = 100)</h4>
              {Object.entries(weights).map(([k, v]) => (
                <div key={k} style={{ display: "grid", gridTemplateColumns: "1fr 60px", alignItems: "center", gap: 8, marginBottom: 6 }}>
                  <label style={{ fontSize: 12, color: "#333" }}>{labelForKey(k)}</label>
                  <input type="number" value={v} min={0} step={1}
                    onChange={(e) => setWeights(prev => ({ ...prev, [k]: Number(e.target.value || "0") } as any))}
                    style={{ width: "100%", padding: 6 }} />
                </div>
              ))}
            </div>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <div>
                <div style={{ fontSize: 12, color: "#666" }}>Overall Score</div>
                <div style={{ fontSize: 28, fontWeight: 600 }}>{totalScore} <span style={{ fontSize: 14, color: "#666" }}>/ 100</span></div>
              </div>
              <div style={{ padding: "6px 10px", borderRadius: 999, background: "#0ea5e9", color: "white", fontSize: 12 }}>{verdict.label}</div>
            </div>
            <progress max={100} value={totalScore} style={{ width: "100%", height: 12, marginTop: 8 }} />
            <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(5,minmax(0,1fr))", marginTop: 8 }}>
              {parts.map((p) => (
                <div key={p.key} style={{ border: "1px solid #eee", borderRadius: 10, padding: 8, fontSize: 12 }}>
                  <div style={{ fontWeight: 600 }}>{p.key}</div>
                  <div>{Math.round(p.score)} / 100</div>
                  <div style={{ color: "#666" }}>Weight {Math.round(p.weight)}%</div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
              <button onClick={saveSnapshotToPeers}>Save snapshot to Peers</button>
              <button onClick={() => updateProfile(defaultProfile())}>Reset current company inputs</button>
            </div>
          </div>
        </div>
      </section>

      {/* Inputs */}
      <section style={{ display: "grid", gap: 16 }}>
        <Panel title="Products & Moat">
          {Object.entries({
            "Stickiness": "stickiness",
            "Switching costs": "switchingCosts",
            "Unique data": "uniqueData",
            "Value proposition": "valueProp",
            "Brand loyalty": "brandLoyalty",
            "Threat of entrants (lower is better)": "entrantThreat",
            "Threat of substitutes (lower is better)": "substituteThreat",
          }).map(([label, key]) => (
            <RangeRow key={key} label={label} value={(profile.moat as any)[key]} onChange={(v) => onMoatChange(key as keyof Moat, v)} />
          ))}
        </Panel>

        <Panel title="Company Quality">
          {Object.entries({
            "Management": "management",
            "Mission/vision clarity": "missionClarity",
            "Capital allocation": "capitalAllocation",
            "Optionality": "optionality",
          }).map(([label, key]) => (
            <RangeRow key={key} label={label} value={(profile.quality as any)[key]} onChange={(v) => onQualityChange(key as keyof Quality, v)} />
          ))}
        </Panel>

        <Panel title="Financials (TTM or latest FY)">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 12 }}>
            {Object.entries({
              "Revenue": "revenue",
              "Gross profit": "grossProfit",
              "EBIT": "ebit",
              "FCF": "fcf",
              "Current assets": "currentAssets",
              "Current liabilities": "currentLiabilities",
              "Invested capital": "investedCapital",
              "Cash": "cash",
              "Debt": "debt",
            }).map(([label, key]) => (
              <label key={key} style={{ fontSize: 12 }}>
                {label}
                <input type="number" step="any" value={(profile.fin as any)[key]}
                  onChange={(e) => onFinChange(key as keyof Fin, parseFloat(e.target.value || "0"))}
                  style={{ width: "100%", padding: 8, marginTop: 4 }} />
              </label>
            ))}
          </div>
          <div style={{ marginTop: 10, padding: 10, background: "#fafafa", borderRadius: 10, fontSize: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", rowGap: 6 }}>
              <span>Gross margin</span><strong style={{ textAlign: "right" }}>{toPctStr(pct(profile.fin.grossProfit, profile.fin.revenue))}</strong>
              <span>EBIT margin</span><strong style={{ textAlign: "right" }}>{toPctStr(pct(profile.fin.ebit, profile.fin.revenue))}</strong>
              <span>FCF margin</span><strong style={{ textAlign: "right" }}>{toPctStr(pct(profile.fin.fcf, profile.fin.revenue))}</strong>
              <span>Current ratio</span><strong style={{ textAlign: "right" }}>{pct(profile.fin.currentAssets, profile.fin.currentLiabilities)?.toFixed(2) ?? "–"}</strong>
              <span>ROCE</span><strong style={{ textAlign: "right" }}>{toPctStr(pct(profile.fin.ebit, profile.fin.investedCapital))}</strong>
              <span>Net debt / FCF</span><strong style={{ textAlign: "right" }}>{profile.fin.fcf ? (((profile.fin.debt ?? 0) - (profile.fin.cash ?? 0)) / profile.fin.fcf).toFixed(2) : "–"}</strong>
            </div>
            <div style={{ marginTop: 6, fontSize: 12, color: "#666" }}>Thresholds auto-adjust for sector (<strong>{company?.sector}</strong>).</div>
          </div>
        </Panel>

        <Panel title="Valuation">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4,minmax(0,1fr))", gap: 12 }}>
            {Object.entries({ PE: "pe", PS: "ps", PB: "pb", PEG: "peg" }).map(([label, key]) => (
              <label key={key} style={{ fontSize: 12 }}>
                {label}
                <input type="number" step="any" value={(profile.val as any)[key]}
                  onChange={(e) => onValChange(key as keyof Val, parseFloat(e.target.value || "0"))}
                  style={{ width: "100%", padding: 8, marginTop: 4 }} />
              </label>
            ))}
          </div>
        </Panel>

        <Panel title="Technical / Macro">
          <RangeRow label="Set-up alignment (1–5)" value={profile.tech.alignment} onChange={onTechChange} />
          <div style={{ fontSize: 12, color: "#666", marginTop: 6 }}>Optional, low weight. Use for timing/context only.</div>
        </Panel>
      </section>

      {/* Peer Compare */}
      <section style={{ marginTop: 16, border: "1px solid #ddd", borderRadius: 12, padding: 16 }}>
        <h3 style={{ marginTop: 0 }}>Peer Compare (saved snapshots)</h3>
        {peers.length === 0 ? (
          <div style={{ fontSize: 13, color: "#666" }}>No peers saved yet. Click “Save snapshot to Peers”.</div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr><Th>Name</Th><Th>Ticker</Th><Th>Sector</Th><Th>Score</Th><Th>Saved</Th><Th>Actions</Th></tr></thead>
              <tbody>
                {peers.map((p: any) => (
                  <tr key={p.ticker} style={{ borderTop: "1px solid #eee" }}>
                    <Td>{p.name}</Td><Td>{p.ticker}</Td><Td>{p.sector}</Td>
                    <Td><strong>{p.score}</strong></Td>
                    <Td>{new Date(p.time).toLocaleString()}</Td>
                    <Td><button onClick={() => setPeers(prev => prev.filter(x => x.ticker !== p.ticker))}>Remove</button></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ marginTop: 10 }}>
          <button onClick={saveSnapshotToPeers}>Save current to Peers</button>
        </div>
      </section>

      <footer style={{ marginTop: 16, color: "#166534", fontSize: 14 }}>
        v0.4: Market selector + API Prefill wired. Use “LSE (FTSE)” for London — we append “.L”.
      </footer>
    </div>
  );
}

/** Add Company Inline **/
function CompanyForm({ onAdd }: { onAdd: (c: Company) => void }) {
  const [name, setName] = useState("");
  const [ticker, setTicker] = useState("");
  const [sector, setSector] = useState("Technology");
  return (
    <div style={{ border: "1px dashed #ccc", padding: 8, borderRadius: 8 }}>
      <div style={{ fontSize: 12, marginBottom: 6 }}>Add company</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 110px 1fr auto", gap: 6 }}>
        <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} style={{ padding: 6 }} />
        <input placeholder="Ticker" value={ticker} onChange={(e) => setTicker(e.target.value.toUpperCase())} style={{ padding: 6 }} />
        <select value={sector} onChange={(e) => setSector(e.target.value)} style={{ padding: 6 }}>
          {["Technology","Consumer Staples","Energy","Healthcare","Financials","Industrials","Consumer Discretionary","Materials","Utilities","Real Estate","Telecom"].map(s => <option key={s}>{s}</option>)}
        </select>
        <button onClick={() => { if (!name || !ticker) return alert("Name and ticker are required"); onAdd({ name, ticker, sector }); setName(""); setTicker(""); }}>Add</button>
      </div>
    </div>
  );
}