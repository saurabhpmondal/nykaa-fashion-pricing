import { loadRows } from "./fetcher.js";
import { solveSP, solveNyriSP, solveMasterPricing } from "./calculator.js";
import {
  NYRI_BAU_TD,
  NYRI_EVENT_TD,
  NYRI_BIG_EVENT_CONTINUE_TARGET_PCT,
  NYRI_BIG_EVENT_NON_CONTINUE_TARGET_PCT
} from "./config.js";
import { applyFilters, getStatuses, isNyriSku } from "./filters.js";
import { renderTable, renderMasterTable } from "./ui.js";
import { exportRows, exportMasterRows } from "./exporter.js";
import { num, money, pct } from "./utils.js";
import { StorageCache } from "./storage.js";

/* ---------------------------- */
/* State */
/* ---------------------------- */

let rawPricingRows = [];
let finalPricingRows = [];
let filteredPricingRows = [];
let isPricingEngineGenerated = false;

let pricingVisibleLimit = 50;
let pricingSearchTimer = null;

const pricingState = {
  mode: "BAU",
  continueTpDiff: "5",
  nonContinueTpDiff: "0",
  status: "ALL",
  search: "",
  nyriOnly: false
};

/* ---------------------------- */
/* Loader Helpers */
/* ---------------------------- */

function setLoaderStatus(text) {
  const el = document.getElementById("loaderStatusText");
  if (el) el.textContent = text;
}

function hideLoader() {
  const loader = document.getElementById("appLoader");
  if (!loader) return;
  loader.classList.add("fade-out");
  setTimeout(() => {
    loader.style.display = "none";
  }, 450);
}

function setPriceEngineLoaderStatus(text) {
  const el = document.getElementById("priceLoaderStatusText");
  if (el) el.textContent = text;
}

function showPriceEngineLoader() {
  const loader = document.getElementById("priceEngineLoader");
  if (!loader) return;
  loader.style.display = "flex";
  loader.classList.remove("fade-out");
}

function hidePriceEngineLoader() {
  const loader = document.getElementById("priceEngineLoader");
  if (!loader) return;
  loader.classList.add("fade-out");
  setTimeout(() => {
    loader.style.display = "none";
  }, 450);
}

/* ---------------------------- */
/* Cached Pricing Engine Rows */
/* ---------------------------- */

/**
 * Strict Rule: Only generate price where sku column has value, and having tp > 0.
 * If NYRI is active: only show and price SKUs starting with NYRI.
 * Else: do not show or price NYRI SKUs (nyri pricing is not in our control).
 * Results are cached locally.
 */
function getNyriModeRuleText(mode) {
  const m = String(mode || "BAU").trim().toUpperCase();
  if (m === "BAU") return `Fixed TD: ${NYRI_BAU_TD}%`;
  if (m === "EVENT") return `Fixed TD: ${NYRI_EVENT_TD}%`;
  return `Cont ${NYRI_BIG_EVENT_CONTINUE_TARGET_PCT}% / Non-Cont ${NYRI_BIG_EVENT_NON_CONTINUE_TARGET_PCT}%`;
}

function computeRowPricing(row, mode, continueTpDiff, nonContinueTpDiff, isNyri) {
  const tp = num(row.tp);
  const mrp = num(row.mrp || row.MRP || row.mcp || row.MCP);
  const erp_sku = (row.erp_sku || "").trim();
  const sku = (row.sku || row.SKU || "").trim();
  const product_id = (row["Product Id"] || row["Product ID"] || row.product_id || row.PRODUCT_ID || row.ProductId || "").trim();
  const channel_sku = (row.channel_sku || row.CHANNEL_SKU || "").trim();
  const brand = (row.Brand || row.brand || row.BRAND || "").trim();
  const url = (row.URL || row.url || "").trim();
  const name = (row.NAME || row.name || row["SKU Name"] || "").trim();
  const erp_status = row.erp_status || "";
  const normalizedMode = String(mode || "BAU").trim().toUpperCase();

  let bauCalc;
  let eventCalc;
  let bigEventCalc;

  if (isNyri) {
    bauCalc = solveNyriSP(tp, mrp, "BAU", erp_status);
    eventCalc = solveNyriSP(tp, mrp, "EVENT", erp_status);
    bigEventCalc = solveNyriSP(tp, mrp, "BIG EVENT", erp_status);
  } else {
    bauCalc = solveSP(
      tp,
      mrp,
      "BAU",
      erp_status,
      normalizedMode === "BAU" ? continueTpDiff : null,
      normalizedMode === "BAU" ? nonContinueTpDiff : null
    );
    eventCalc = solveSP(
      tp,
      mrp,
      "EVENT",
      erp_status,
      normalizedMode === "EVENT" ? continueTpDiff : null,
      normalizedMode === "EVENT" ? nonContinueTpDiff : null
    );
    bigEventCalc = solveSP(
      tp,
      mrp,
      "BIG EVENT",
      erp_status,
      normalizedMode === "BIG EVENT" ? continueTpDiff : null,
      normalizedMode === "BIG EVENT" ? nonContinueTpDiff : null
    );
  }

  const calc =
    normalizedMode === "BIG EVENT" || normalizedMode === "BIG_EVENT"
      ? bigEventCalc
      : normalizedMode === "EVENT"
        ? eventCalc
        : bauCalc;

  return {
    erp_sku,
    sku,
    product_id,
    channel_sku,
    brand,
    erp_status,
    url,
    name,
    tp,
    mrp,
    mcp: mrp,
    ...calc,
    bauSp: bauCalc.sp,
    eventSp: eventCalc.sp,
    bigEventSp: bigEventCalc.sp
  };
}

function getCalculatedPricingRows(mode, continueTpDiff, nonContinueTpDiff, nyriOnly = false) {
  const cacheKey = nyriOnly
    ? `pricing_calc_nyri_${mode}`
    : `pricing_calc_${mode}_${continueTpDiff}_${nonContinueTpDiff}_std`;
  const cached = StorageCache.get(cacheKey);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  // Filter: ONLY generate price where sku column has a value AND tp is a number, respecting NYRI toggle
  const validRows = rawPricingRows.filter(row => {
    const sku = (row.sku || row.SKU || "").trim();
    const tp = parseFloat(row.tp);
    if (!sku || isNaN(tp)) return false;

    const isNyri = isNyriSku(row);
    if (nyriOnly && !isNyri) return false;
    if (!nyriOnly && isNyri) return false;

    return true;
  });

  const computed = validRows.map(row =>
    computeRowPricing(row, mode, continueTpDiff, nonContinueTpDiff, nyriOnly)
  );

  StorageCache.set(cacheKey, computed);
  return computed;
}

function buildPricingRows() {
  finalPricingRows = getCalculatedPricingRows(
    pricingState.mode,
    pricingState.continueTpDiff,
    pricingState.nonContinueTpDiff,
    pricingState.nyriOnly
  );
}

/* ---------------------------- */
/* Dropdowns Population */
/* ---------------------------- */

export function updateTpDiffOptions(mode = pricingState.mode) {
  const contSelect = document.getElementById("continueTpDiffSelect");
  const nonContSelect = document.getElementById("nonContinueTpDiffSelect");
  const contLabel = document.getElementById("continueTpDiffLabel");
  const nonContLabel = document.getElementById("nonContinueTpDiffLabel");

  if (!contSelect || !nonContSelect) return;

  if (pricingState.nyriOnly) {
    const m = String(mode || "BAU").trim().toUpperCase();
    if (m === "BIG EVENT" || m === "BIG_EVENT") {
      if (contLabel) contLabel.textContent = "Continue (Nyri)";
      if (nonContLabel) nonContLabel.textContent = "Non-Continue (Nyri)";
      contSelect.innerHTML = `<option value="nyri">${NYRI_BIG_EVENT_CONTINUE_TARGET_PCT}%</option>`;
      nonContSelect.innerHTML = `<option value="nyri">${NYRI_BIG_EVENT_NON_CONTINUE_TARGET_PCT}%</option>`;
    } else {
      if (contLabel) contLabel.textContent = "Nyri Rule";
      if (nonContLabel) nonContLabel.textContent = "Nyri Commercials";
      contSelect.innerHTML = `<option value="nyri">${getNyriModeRuleText(mode)}</option>`;
      nonContSelect.innerHTML = `<option value="nyri">46% Comm · ₹30 Disp</option>`;
    }
    contSelect.disabled = true;
    nonContSelect.disabled = true;
    return;
  }

  if (contLabel) contLabel.textContent = "Continue TP Diff";
  if (nonContLabel) nonContLabel.textContent = "Non-Continue TP Diff";
  contSelect.disabled = false;
  nonContSelect.disabled = false;

  const prevCont = pricingState.continueTpDiff;
  const prevNonCont = pricingState.nonContinueTpDiff;

  if (mode === "BAU") {
    contSelect.innerHTML = `
      <option value="5">+5%</option>
      <option value="0">0%</option>
    `;
    nonContSelect.innerHTML = `
      <option value="0">0%</option>
      <option value="-10">-10%</option>
    `;
    contSelect.value = (prevCont === "5" || prevCont === "0") ? prevCont : "5";
    nonContSelect.value = (prevNonCont === "0" || prevNonCont === "-10") ? prevNonCont : "0";
  } else if (mode === "EVENT") {
    contSelect.innerHTML = `
      <option value="-10">-10%</option>
      <option value="-12">-12%</option>
    `;
    nonContSelect.innerHTML = `
      <option value="-20">-20%</option>
      <option value="-30">-30%</option>
    `;
    contSelect.value = (prevCont === "-10" || prevCont === "-12") ? prevCont : "-10";
    nonContSelect.value = (prevNonCont === "-20" || prevNonCont === "-30") ? prevNonCont : "-20";
  } else {
    // BIG EVENT mode
    contSelect.innerHTML = `
      <option value="-15">-15%</option>
    `;
    nonContSelect.innerHTML = `
      <option value="-40">-40%</option>
    `;
    contSelect.value = "-15";
    nonContSelect.value = "-40";
  }

  pricingState.continueTpDiff = contSelect.value;
  pricingState.nonContinueTpDiff = nonContSelect.value;
}

function populateDropdowns() {
  // Pricing status dropdown
  const statusEl = document.getElementById("statusSelect");
  if (statusEl) {
    const statuses = getStatuses(rawPricingRows, pricingState.nyriOnly);
    const prevStatus = pricingState.status;
    statusEl.innerHTML =
      `<option value="ALL">All Statuses</option>` +
      statuses.map(s => `<option value="${s}">${s}</option>`).join("");
    
    if (statuses.includes(prevStatus)) {
      statusEl.value = prevStatus;
    } else {
      statusEl.value = "ALL";
      pricingState.status = "ALL";
    }
  }

  // Pricing Mode TP Diff relation dropdowns
  updateTpDiffOptions(pricingState.mode);
}

/* ---------------------------- */
/* Confirmation Modal Controls */
/* ---------------------------- */

function openConfirmModal() {
  const modal = document.getElementById("confirmGenerateModal");
  if (!modal) {
    runPriceEngine(false);
    return;
  }

  const modeEl = document.getElementById("confirmModalMode");
  const contLabelEl = document.getElementById("confirmModalContinueLabel");
  const nonContLabelEl = document.getElementById("confirmModalNonContinueLabel");
  const contEl = document.getElementById("confirmModalContinue");
  const nonContEl = document.getElementById("confirmModalNonContinue");
  const nyriEl = document.getElementById("confirmModalNyri");
  const skuCountEl = document.getElementById("confirmModalSkuCount");
  const noteEl = document.getElementById("confirmModalNote");

  if (modeEl) modeEl.textContent = pricingState.mode;

  if (pricingState.nyriOnly) {
    const isBigEvent = pricingState.mode === "BIG EVENT";
    if (isBigEvent) {
      if (contLabelEl) contLabelEl.textContent = "Continue TP Profit (Nyri)";
      if (nonContLabelEl) nonContLabelEl.textContent = "Non-Continue TP Profit (Nyri)";
      if (contEl) contEl.textContent = `${NYRI_BIG_EVENT_CONTINUE_TARGET_PCT}%`;
      if (nonContEl) nonContEl.textContent = `${NYRI_BIG_EVENT_NON_CONTINUE_TARGET_PCT}%`;
    } else {
      if (contLabelEl) contLabelEl.textContent = "Nyri Pricing Rule";
      if (nonContLabelEl) nonContLabelEl.textContent = "Nyri Commercials";
      if (contEl) contEl.textContent = getNyriModeRuleText(pricingState.mode);
      if (nonContEl) nonContEl.textContent = "46% Comm · 0.5% TCS · ₹30 Disp";
    }
    if (nyriEl) {
      nyriEl.textContent = "NYRI Brand Logic";
      nyriEl.className = "confirm-value font-bold text-pink";
    }
    if (noteEl) {
      noteEl.textContent = isBigEvent
        ? `Nyri Big Event solves SP to target ${NYRI_BIG_EVENT_CONTINUE_TARGET_PCT}% TP Profit % for Continue and ${NYRI_BIG_EVENT_NON_CONTINUE_TARGET_PCT}% for Non-Continue (46% commission + 18% GST, 0.5% TCS on 5% taxable value, ₹30 dispatch) and derives rounded TD%.`
        : `Nyri ${pricingState.mode} applies a fixed ${pricingState.mode === "BAU" ? NYRI_BAU_TD : NYRI_EVENT_TD}% TD on MRP and calculates commercials (46% commission + 18% GST, 0.5% TCS, ₹30 dispatch).`;
    }
  } else {
    const contVal = parseFloat(pricingState.continueTpDiff);
    const nonContVal = parseFloat(pricingState.nonContinueTpDiff);
    if (contLabelEl) contLabelEl.textContent = "Continue TP Diff";
    if (nonContLabelEl) nonContLabelEl.textContent = "Non-Continue TP Diff";
    if (contEl) contEl.textContent = `${contVal >= 0 ? '+' : ''}${pricingState.continueTpDiff}%`;
    if (nonContEl) nonContEl.textContent = `${nonContVal >= 0 ? '+' : ''}${pricingState.nonContinueTpDiff}%`;
    if (nyriEl) {
      nyriEl.textContent = "Standard (NYRI Excluded)";
      nyriEl.className = "confirm-value font-bold";
    }
    if (noteEl) {
      noteEl.textContent = "The engine will solve optimal SP, Trade Discounts, GST, marketplace commissions, and post-CODB payouts for each SKU according to these target diffs.";
    }
  }

  if (skuCountEl) {
    const nyriOnly = Boolean(pricingState.nyriOnly);
    const validCount = rawPricingRows.filter(r => {
      const sku = (r.sku || r.SKU || "").trim();
      const tp = parseFloat(r.tp);
      if (!sku || isNaN(tp)) return false;
      const isNyri = isNyriSku(r);
      return nyriOnly ? isNyri : !isNyri;
    }).length;
    skuCountEl.textContent = `${validCount.toLocaleString()} Eligible SKUs`;
  }

  modal.style.display = "flex";
}

function closeConfirmModal() {
  const modal = document.getElementById("confirmGenerateModal");
  if (modal) modal.style.display = "none";
}

/* ---------------------------- */
/* Price Engine Trigger Runner */
/* ---------------------------- */

async function runPriceEngine(forceRefresh = false) {
  showPriceEngineLoader();
  setPriceEngineLoaderStatus("Connecting to pricing catalog...");

  try {
    if (forceRefresh) {
      StorageCache.clear();
      rawPricingRows = [];
    }

    if (!rawPricingRows || !rawPricingRows.length) {
      rawPricingRows = (await loadRows(forceRefresh)) || [];
    }

    const nyriOnly = Boolean(pricingState.nyriOnly);
    const validRows = rawPricingRows.filter(r => {
      const sku = (r.sku || r.SKU || "").trim();
      const tp = parseFloat(r.tp);
      if (!sku || isNaN(tp)) return false;
      const isNyri = isNyriSku(r);
      return nyriOnly ? isNyri : !isNyri;
    });

    setPriceEngineLoaderStatus(`Calculating SP, commissions, GST & margins across ${validRows.length.toLocaleString()} valid SKUs...`);
    
    // Allow UI frame to update loader
    await new Promise(resolve => setTimeout(resolve, 60));

    buildPricingRows();
    isPricingEngineGenerated = true;
    StorageCache.set("pricing_engine_generated", true);

    const btnText = document.getElementById("generatePricesBtnText");
    const liveDataText = document.getElementById("liveDataText");

    if (btnText) {
      btnText.textContent = "Re-Generate Prices";
    }
    if (liveDataText) {
      liveDataText.textContent = `${validRows.length.toLocaleString()} SKUs Calculated ${nyriOnly ? '(NYRI)' : ''}`;
    }

    setPriceEngineLoaderStatus("Refreshing pricing view...");
    
    populateDropdowns();
    refreshPricingTable(false);

    setPriceEngineLoaderStatus("Pricing ready!");
    setTimeout(hidePriceEngineLoader, 300);
  } catch (err) {
    console.error("Price engine execution error:", err);
    setPriceEngineLoaderStatus("Error running price engine!");
    setTimeout(hidePriceEngineLoader, 1000);
  }
}

/* ---------------------------- */
/* Refresh Table */
/* ---------------------------- */

function refreshPricingTable(recalculate = false) {
  if (isPricingEngineGenerated && rawPricingRows.length) {
    if (recalculate || !finalPricingRows || !finalPricingRows.length) {
      buildPricingRows();
    }
    filteredPricingRows = applyFilters(finalPricingRows, pricingState);
  } else {
    finalPricingRows = [];
    filteredPricingRows = [];
  }

  renderTable(filteredPricingRows, pricingVisibleLimit);

  const modeLabel = document.getElementById("modeLabel");
  if (modeLabel) {
    modeLabel.textContent = pricingState.mode;
    modeLabel.className = "summary-meta-val";
  }

  const contPillLabel = document.getElementById("continuePillLabel");
  const contLabel = document.getElementById("continueDiffLabel");
  const nonContPillLabel = document.getElementById("nonContinuePillLabel");
  const nonContLabel = document.getElementById("nonContinueDiffLabel");
  const nyriLabel = document.getElementById("nyriStatusLabel");

  if (pricingState.nyriOnly) {
    const isBigEvent = pricingState.mode === "BIG EVENT";
    if (isBigEvent) {
      if (contPillLabel) contPillLabel.textContent = "Continue";
      if (contLabel) {
        contLabel.textContent = `${NYRI_BIG_EVENT_CONTINUE_TARGET_PCT}%`;
        contLabel.className = "summary-meta-val is-neg";
      }
      if (nonContPillLabel) nonContPillLabel.textContent = "Non-Continue";
      if (nonContLabel) {
        nonContLabel.textContent = `${NYRI_BIG_EVENT_NON_CONTINUE_TARGET_PCT}%`;
        nonContLabel.className = "summary-meta-val is-neg";
      }
    } else {
      if (contPillLabel) contPillLabel.textContent = "Nyri Rule";
      if (contLabel) {
        contLabel.textContent = getNyriModeRuleText(pricingState.mode);
        contLabel.className = "summary-meta-val";
      }
      if (nonContPillLabel) nonContPillLabel.textContent = "Commercials";
      if (nonContLabel) {
        nonContLabel.textContent = "Comm 46% · Disp ₹30";
        nonContLabel.className = "summary-meta-val";
      }
    }
    if (nyriLabel) {
      nyriLabel.textContent = "ON (Nyri Only)";
      nyriLabel.className = "summary-meta-val is-nyri";
    }
  } else {
    if (contPillLabel) contPillLabel.textContent = "Continue";
    if (contLabel) {
      const v = parseFloat(pricingState.continueTpDiff);
      contLabel.textContent = `${v >= 0 ? '+' : ''}${pricingState.continueTpDiff}%`;
      contLabel.className = `summary-meta-val ${v >= 0 ? "is-pos" : "is-neg"}`;
    }
    if (nonContPillLabel) nonContPillLabel.textContent = "Non-Continue";
    if (nonContLabel) {
      const v = parseFloat(pricingState.nonContinueTpDiff);
      nonContLabel.textContent = `${v >= 0 ? '+' : ''}${pricingState.nonContinueTpDiff}%`;
      nonContLabel.className = `summary-meta-val ${v >= 0 ? "is-pos" : "is-neg"}`;
    }
    if (nyriLabel) {
      nyriLabel.textContent = "OFF (Excluded)";
      nyriLabel.className = "summary-meta-val";
    }
  }

  const liveDataText = document.getElementById("liveDataText");
  if (liveDataText && isPricingEngineGenerated) {
    liveDataText.textContent = `${finalPricingRows.length.toLocaleString()} SKUs Calculated ${pricingState.nyriOnly ? '(NYRI)' : ''}`;
  }
}

/* ---------------------------- */
/* Event Listeners */
/* ---------------------------- */

function bindEvents() {
  // Pricing Mode
  document.getElementById("modeSelect")?.addEventListener("change", e => {
    pricingState.mode = e.target.value;
    updateTpDiffOptions(pricingState.mode);
    pricingVisibleLimit = 50;
    refreshPricingTable(true);
  });

  // Continue TP Diff
  document.getElementById("continueTpDiffSelect")?.addEventListener("change", e => {
    pricingState.continueTpDiff = e.target.value;
    pricingVisibleLimit = 50;
    refreshPricingTable(true);
  });

  // Non-Continue TP Diff
  document.getElementById("nonContinueTpDiffSelect")?.addEventListener("change", e => {
    pricingState.nonContinueTpDiff = e.target.value;
    pricingVisibleLimit = 50;
    refreshPricingTable(true);
  });

  // Status Filter
  document.getElementById("statusSelect")?.addEventListener("change", e => {
    pricingState.status = e.target.value;
    pricingVisibleLimit = 50;
    refreshPricingTable(false);
  });

  // Search input (debounced by 150ms)
  document.getElementById("searchInput")?.addEventListener("input", e => {
    clearTimeout(pricingSearchTimer);
    pricingSearchTimer = setTimeout(() => {
      pricingState.search = e.target.value;
      pricingVisibleLimit = 50;
      refreshPricingTable(false);
    }, 150);
  });

  // NYRI Toggle Button
  const nyriBtn = document.getElementById("nyriToggleBtn");
  const nyriText = document.getElementById("nyriToggleText");

  nyriBtn?.addEventListener("click", () => {
    pricingState.nyriOnly = !pricingState.nyriOnly;
    
    if (pricingState.nyriOnly) {
      nyriBtn.classList.add("active");
      nyriBtn.setAttribute("aria-pressed", "true");
      if (nyriText) nyriText.textContent = "NYRI: ON";
    } else {
      nyriBtn.classList.remove("active");
      nyriBtn.setAttribute("aria-pressed", "false");
      if (nyriText) nyriText.textContent = "NYRI: OFF";
    }

    pricingVisibleLimit = 50;
    populateDropdowns();
    refreshPricingTable(true);
  });

  // Pagination
  document.getElementById("loadMoreBtn")?.addEventListener("click", () => {
    pricingVisibleLimit += 50;
    renderTable(filteredPricingRows, pricingVisibleLimit);
  });

  // CSV Export (Current Filtered View with BAU SP, Event SP, Big Event SP as last 3 columns)
  document.getElementById("exportBtn")?.addEventListener("click", () => {
    exportRows(filteredPricingRows, pricingState);
  });

  // Confirmation Modal Triggers
  document.getElementById("generatePricesBtn")?.addEventListener("click", openConfirmModal);
  document.getElementById("cancelGenerateBtn")?.addEventListener("click", closeConfirmModal);
  document.getElementById("proceedGenerateBtn")?.addEventListener("click", () => {
    closeConfirmModal();
    runPriceEngine(false);
  });

  // Close modal when clicking overlay background
  document.getElementById("confirmGenerateModal")?.addEventListener("click", e => {
    if (e.target.id === "confirmGenerateModal") {
      closeConfirmModal();
    }
  });

  document.addEventListener("click", e => {
    if (e.target.closest(".trigger-price-engine")) {
      openConfirmModal();
    }
  });

  // Topbar Refresh Live Data Button
  document.getElementById("refreshAllDataBtn")?.addEventListener("click", async () => {
    StorageCache.clear();
    const liveDataText = document.getElementById("liveDataText");
    if (liveDataText) liveDataText.textContent = "Refreshing catalog...";
    setLoaderStatus("Refreshing live pricing catalog from Google Sheets...");
    const loader = document.getElementById("appLoader");
    if (loader) {
      loader.style.display = "flex";
      loader.classList.remove("fade-out");
    }
    await init(true);
  });

  // Navigation Tabs (Pricing Engine <-> Margin Calculator)
  document.querySelectorAll(".nav-tab[data-view]").forEach(btn => {
    btn.addEventListener("click", () => {
      const targetView = btn.getAttribute("data-view");
      document.querySelectorAll(".nav-tab").forEach(t => t.classList.remove("active"));
      btn.classList.add("active");
      document.querySelectorAll(".app-view").forEach(v => {
        v.classList.toggle("active", v.id === targetView);
      });
      if (targetView === "viewCalculator") {
        document.getElementById("calcSkuInput")?.focus();
      } else if (targetView === "viewMasterPricing") {
        refreshMasterPricingTable(false);
      }
    });
  });

  bindMasterPricingEvents();
  bindMarginCalculatorEvents();
}

/* ---------------------------- */
/* Master Pricing Workspace */
/* ---------------------------- */

let masterPricingRows = [];
let filteredMasterRows = [];
let masterVisibleLimit = 50;
let masterSearchTimer = null;

const masterState = {
  search: "",
  status: "ALL",
  group: "ALL",
  nyriOnly: false
};

function getCalculatedMasterRows(nyriOnly = false) {
  const cacheKey = `master_pricing_${nyriOnly ? "nyri" : "std"}`;
  const cached = StorageCache.get(cacheKey);
  if (cached && Array.isArray(cached) && cached.length > 0) {
    return cached;
  }

  const validRows = rawPricingRows.filter(row => {
    const sku = (row.sku || row.SKU || "").trim();
    const tp = parseFloat(row.tp);
    if (!sku || isNaN(tp)) return false;
    const isNyri = isNyriSku(row);
    return nyriOnly ? isNyri : !isNyri;
  });

  const computed = validRows.map(row => {
    const tp = num(row.tp);
    const mrp = num(row.mrp || row.MRP || row.mcp || row.MCP);
    const erp_sku = (row.erp_sku || "").trim();
    const sku = (row.sku || row.SKU || "").trim();
    const product_id = (row["Product Id"] || row["Product ID"] || row.product_id || row.PRODUCT_ID || row.ProductId || "").trim();
    const channel_sku = (row.channel_sku || row.CHANNEL_SKU || "").trim();
    const brand = (row.Brand || row.brand || row.BRAND || "").trim();
    const url = (row.URL || row.url || "").trim();
    const name = (row.NAME || row.name || row["SKU Name"] || "").trim();
    const erp_status = (row.erp_status || "").trim();

    const master = solveMasterPricing(tp, mrp, erp_status, nyriOnly);

    return {
      erp_sku,
      sku,
      product_id,
      channel_sku,
      brand,
      erp_status,
      url,
      name,
      tp,
      mrp,
      ...master
    };
  });

  StorageCache.set(cacheKey, computed);
  return computed;
}

function populateMasterStatusDropdown() {
  const statusEl = document.getElementById("masterStatusSelect");
  if (!statusEl) return;
  const statuses = getStatuses(rawPricingRows, masterState.nyriOnly);
  const prev = masterState.status;
  statusEl.innerHTML =
    `<option value="ALL">All Statuses</option>` +
    statuses.map(s => `<option value="${s}">${s}</option>`).join("");
  if (statuses.includes(prev)) {
    statusEl.value = prev;
  } else {
    statusEl.value = "ALL";
    masterState.status = "ALL";
  }
}

function applyMasterFilters(rows) {
  const q = String(masterState.search || "").trim().toLowerCase();
  const statusFilter = String(masterState.status || "ALL").trim().toLowerCase();
  const groupFilter = String(masterState.group || "ALL").trim().toUpperCase();
  const nyriOnly = Boolean(masterState.nyriOnly);

  return rows.filter(row => {
    if (!String(row.sku || "").trim()) return false;
    const isNyri = isNyriSku(row);
    if (nyriOnly && !isNyri) return false;
    if (!nyriOnly && isNyri) return false;

    if (statusFilter !== "all" && String(row.erp_status || "").trim().toLowerCase() !== statusFilter) {
      return false;
    }

    if (groupFilter !== "ALL" && row.groupLabel !== groupFilter) {
      return false;
    }

    if (q) {
      const hit =
        String(row.sku || "").toLowerCase().includes(q) ||
        String(row.erp_sku || "").toLowerCase().includes(q) ||
        String(row.channel_sku || "").toLowerCase().includes(q) ||
        String(row.product_id || "").toLowerCase().includes(q) ||
        String(row.brand || "").toLowerCase().includes(q) ||
        String(row.name || "").toLowerCase().includes(q);
      if (!hit) return false;
    }

    return true;
  });
}

function refreshMasterPricingTable(recalculate = false) {
  if (rawPricingRows.length && (recalculate || !masterPricingRows.length)) {
    masterPricingRows = getCalculatedMasterRows(masterState.nyriOnly);
  }
  filteredMasterRows = applyMasterFilters(masterPricingRows);
  renderMasterTable(filteredMasterRows, masterVisibleLimit);

  const scopeEl = document.getElementById("masterScopeLabel");
  const rulesEl = document.getElementById("masterRulesLabel");
  if (scopeEl) {
    if (masterState.nyriOnly) {
      scopeEl.textContent = "NYRI SKUs Only";
      scopeEl.className = "summary-meta-val is-nyri";
    } else {
      scopeEl.textContent = "Standard (NYRI Excluded)";
      scopeEl.className = "summary-meta-val";
    }
  }
  const contPillsEl = document.getElementById("masterContinueRulePills");
  const nonContPillsEl = document.getElementById("masterNonContinueRulePills");
  if (contPillsEl && nonContPillsEl) {
    if (masterState.nyriOnly) {
      contPillsEl.innerHTML =
        `<span class="master-rule-chip"><strong>BAU:</strong> TD 55%</span>` +
        `<span class="master-rule-chip"><strong>Event:</strong> TD 57%</span>` +
        `<span class="master-rule-chip"><strong>Big Event:</strong> -20%</span>`;
      nonContPillsEl.innerHTML =
        `<span class="master-rule-chip"><strong>BAU:</strong> TD 55%</span>` +
        `<span class="master-rule-chip"><strong>Event:</strong> TD 57%</span>` +
        `<span class="master-rule-chip"><strong>Big Event:</strong> -40%</span>`;
    } else {
      contPillsEl.innerHTML =
        `<span class="master-rule-chip"><strong>BAU:</strong> +5%</span>` +
        `<span class="master-rule-chip"><strong>Event:</strong> -10%</span>` +
        `<span class="master-rule-chip"><strong>Big Event:</strong> -17%</span>`;
      nonContPillsEl.innerHTML =
        `<span class="master-rule-chip"><strong>BAU:</strong> -20%</span>` +
        `<span class="master-rule-chip"><strong>Event:</strong> -30%</span>` +
        `<span class="master-rule-chip"><strong>Big Event:</strong> -40%</span>`;
    }
  }
  if (rulesEl) {
    rulesEl.textContent = masterState.nyriOnly
      ? "Nyri: BAU 55% TD · Event 57% TD · Big Event Cont -20% / Non-Cont -40%"
      : "Cont +5 / -10 / -17 · Non-Cont -20 / -30 / -40";
  }
}

function bindMasterPricingEvents() {
  document.getElementById("masterSearchInput")?.addEventListener("input", e => {
    clearTimeout(masterSearchTimer);
    masterSearchTimer = setTimeout(() => {
      masterState.search = e.target.value;
      masterVisibleLimit = 50;
      refreshMasterPricingTable(false);
    }, 150);
  });

  document.getElementById("masterStatusSelect")?.addEventListener("change", e => {
    masterState.status = e.target.value;
    masterVisibleLimit = 50;
    refreshMasterPricingTable(false);
  });

  document.getElementById("masterGroupSelect")?.addEventListener("change", e => {
    masterState.group = e.target.value;
    masterVisibleLimit = 50;
    refreshMasterPricingTable(false);
  });

  const nyriBtn = document.getElementById("masterNyriToggleBtn");
  const nyriText = document.getElementById("masterNyriToggleText");
  nyriBtn?.addEventListener("click", () => {
    masterState.nyriOnly = !masterState.nyriOnly;
    if (masterState.nyriOnly) {
      nyriBtn.classList.add("active");
      nyriBtn.setAttribute("aria-pressed", "true");
      if (nyriText) nyriText.textContent = "NYRI: ON";
    } else {
      nyriBtn.classList.remove("active");
      nyriBtn.setAttribute("aria-pressed", "false");
      if (nyriText) nyriText.textContent = "NYRI: OFF";
    }
    masterVisibleLimit = 50;
    populateMasterStatusDropdown();
    refreshMasterPricingTable(true);
  });

  document.getElementById("masterLoadMoreBtn")?.addEventListener("click", () => {
    masterVisibleLimit += 50;
    renderMasterTable(filteredMasterRows, masterVisibleLimit);
  });

  document.getElementById("masterExportBtn")?.addEventListener("click", () => {
    exportMasterRows(filteredMasterRows, masterState);
  });
}

/* ---------------------------- */
/* Margin Calculator */
/* ---------------------------- */

let selectedCalcRow = null;

function getValidCatalogRows() {
  return rawPricingRows.filter(r => {
    const sku = (r.sku || r.SKU || "").trim();
    const tp = parseFloat(r.tp);
    return Boolean(sku) && !isNaN(tp);
  });
}

function getRowField(row, keys) {
  for (const key of keys) {
    if (row[key] !== undefined && String(row[key]).trim() !== "") {
      return String(row[key]).trim();
    }
  }
  return "";
}

function findExactOrBestSku(query) {
  const q = String(query || "").trim().toUpperCase();
  if (!q) return null;
  const rows = getValidCatalogRows();

  const exact = rows.find(r =>
    getRowField(r, ["sku", "SKU"]).toUpperCase() === q ||
    getRowField(r, ["erp_sku"]).toUpperCase() === q ||
    getRowField(r, ["channel_sku", "CHANNEL_SKU"]).toUpperCase() === q ||
    getRowField(r, ["Product Id", "Product ID", "product_id"]).toUpperCase() === q
  );
  if (exact) return exact;

  return rows.find(r =>
    getRowField(r, ["sku", "SKU"]).toUpperCase().includes(q) ||
    getRowField(r, ["erp_sku"]).toUpperCase().includes(q) ||
    getRowField(r, ["channel_sku", "CHANNEL_SKU"]).toUpperCase().includes(q) ||
    getRowField(r, ["Product Id", "Product ID", "product_id"]).toUpperCase().includes(q)
  ) || null;
}

function getSkuSuggestions(query, limit = 8) {
  const q = String(query || "").trim().toUpperCase();
  if (!q) return [];
  const rows = getValidCatalogRows();
  const out = [];
  for (const r of rows) {
    const sku = getRowField(r, ["sku", "SKU"]).toUpperCase();
    const erp = getRowField(r, ["erp_sku"]).toUpperCase();
    const ch = getRowField(r, ["channel_sku", "CHANNEL_SKU"]).toUpperCase();
    const pid = getRowField(r, ["Product Id", "Product ID", "product_id"]).toUpperCase();
    const name = getRowField(r, ["SKU Name", "NAME", "name"]).toUpperCase();
    if (sku.includes(q) || erp.includes(q) || ch.includes(q) || pid.includes(q) || name.includes(q)) {
      out.push(r);
      if (out.length >= limit) break;
    }
  }
  return out;
}

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function hideCalcSuggestions() {
  const box = document.getElementById("calcSkuSuggestions");
  if (box) {
    box.hidden = true;
    box.innerHTML = "";
  }
}

function renderCalcSuggestions(query) {
  const box = document.getElementById("calcSkuSuggestions");
  if (!box) return;
  const matches = getSkuSuggestions(query, 8);
  if (!matches.length) {
    hideCalcSuggestions();
    return;
  }

  box.innerHTML = matches.map(r => {
    const sku = getRowField(r, ["sku", "SKU"]);
    const erp = getRowField(r, ["erp_sku"]);
    const brand = getRowField(r, ["Brand", "brand", "BRAND"]) || (isNyriSku(r) ? "NYRI" : "SATRANI");
    const status = getRowField(r, ["erp_status"]) || "N/A";
    const isNyri = isNyriSku(r);
    return `
      <button type="button" class="calc-suggestion-item" data-sku="${escapeHtml(sku)}">
        <div class="calc-suggestion-main">
          <span class="calc-suggestion-sku">${escapeHtml(sku)}</span>
          <span class="calc-suggestion-sub">${escapeHtml(erp || "N/A")} · ${escapeHtml(status)}</span>
        </div>
        <span class="badge ${isNyri ? "badge-nyri" : "badge-info"}">${escapeHtml(brand)}</span>
      </button>
    `;
  }).join("");

  box.hidden = false;
}

function syncCalcPresetHighlight(val) {
  const parsed = parseFloat(val);
  document.querySelectorAll("#calcPresets .calc-preset-btn").forEach(btn => {
    const presetVal = parseFloat(btn.getAttribute("data-diff"));
    btn.classList.toggle("active", !isNaN(parsed) && parsed === presetVal);
  });
}

function renderCalcItem(label, value, extraClass = "", valueClass = "") {
  return `
    <div class="sim-item ${extraClass}">
      <div class="sim-item-label">${label}</div>
      <div class="sim-item-value ${valueClass}">${value}</div>
    </div>
  `;
}

function renderNyriPricingCard(title, ruleText, calc, isFeatured = false) {
  const isProfit = calc.tpProfitRs >= 0;
  const profitCls = isProfit ? "profit-pos" : "profit-neg";
  return `
    <div class="nyri-price-card ${isFeatured ? "featured" : ""}">
      <div class="nyri-card-head">
        <div class="nyri-card-title">${title}</div>
        <div class="nyri-card-rule">${ruleText}</div>
      </div>

      <div class="nyri-card-sp-block">
        <div class="nyri-sp-label">Selling Price</div>
        <div class="nyri-sp-value">₹${money(calc.sp)}</div>
        <div class="nyri-td-line">TD <strong>${calc.td}%</strong></div>
      </div>

      <div class="nyri-card-metrics">
        <div class="nyri-metric-row">
          <span>Payout After CODB</span>
          <strong class="font-mono ${profitCls}">₹${money(calc.payoutAfterCODB)}</strong>
        </div>
        <div class="nyri-metric-row">
          <span>TP Profit %</span>
          <strong class="font-mono ${profitCls}">${pct(calc.tpProfitPct)}%</strong>
        </div>
        <div class="nyri-metric-row">
          <span>TP Profit ₹</span>
          <strong class="font-mono ${profitCls}">₹${money(calc.tpProfitRs)}</strong>
        </div>
      </div>

      <div class="nyri-card-breakdown">
        <div class="nyri-break-row">
          <span>Taxable Value</span>
          <span class="font-mono">₹${money(calc.taxableValue)}</span>
        </div>
        <div class="nyri-break-row">
          <span>GST (5%)</span>
          <span class="font-mono">₹${money(calc.gst)}</span>
        </div>
        <div class="nyri-break-row">
          <span>Commission (46%)</span>
          <span class="font-mono">₹${money(calc.commission)}</span>
        </div>
        <div class="nyri-break-row">
          <span>GST on Comm (18%)</span>
          <span class="font-mono">₹${money(calc.gstComm)}</span>
        </div>
        <div class="nyri-break-row">
          <span>TCS (0.5%)</span>
          <span class="font-mono">₹${money(calc.tcs)}</span>
        </div>
        <div class="nyri-break-row">
          <span>Dispatch</span>
          <span class="font-mono">₹${money(calc.dispatch)}</span>
        </div>
      </div>
    </div>
  `;
}

function syncCalcInputMode(isNyri) {
  const diffGroup = document.getElementById("calcTpDiffGroup");
  const nyriNotice = document.getElementById("calcNyriModeNotice");
  const runText = document.getElementById("calcRunBtnText");
  if (diffGroup) diffGroup.hidden = Boolean(isNyri);
  if (nyriNotice) nyriNotice.hidden = !isNyri;
  if (runText) runText.textContent = isNyri ? "Refresh Pricing" : "Calculate Margin";
}

function renderMarginCalculator(row, tpDiffRaw) {
  const metaEl = document.getElementById("calcSkuMeta");
  const emptyEl = document.getElementById("calcEmptyState");
  const resultEl = document.getElementById("calcResultContent");
  if (!metaEl || !emptyEl || !resultEl) return;

  if (!row) {
    syncCalcInputMode(false);
    const query = (document.getElementById("calcSkuInput")?.value || "").trim();
    metaEl.hidden = true;
    metaEl.innerHTML = "";
    if (query) {
      emptyEl.hidden = true;
      resultEl.hidden = false;
      resultEl.innerHTML = `
        <div class="calc-not-found">
          <h4>SKU Not Found</h4>
          <p>No valid SKU matched <span class="font-mono font-bold">${escapeHtml(query)}</span> in the loaded catalog (blank-SKU rows are excluded).</p>
        </div>
      `;
    } else {
      emptyEl.hidden = false;
      resultEl.hidden = true;
      resultEl.innerHTML = "";
    }
    return;
  }

  const tpDiff = parseFloat(tpDiffRaw);
  const effectiveTpDiff = isNaN(tpDiff) ? 0 : tpDiff;
  const isNyri = isNyriSku(row);
  syncCalcInputMode(isNyri);

  const sku = getRowField(row, ["sku", "SKU"]);
  const erpSku = getRowField(row, ["erp_sku"]) || "N/A";
  const channelSku = getRowField(row, ["channel_sku", "CHANNEL_SKU"]) || "N/A";
  const productId = getRowField(row, ["Product Id", "Product ID", "product_id", "PRODUCT_ID"]) || "N/A";
  const brand = getRowField(row, ["Brand", "brand", "BRAND"]) || (isNyri ? "NYRI" : "SATRANI");
  const status = getRowField(row, ["erp_status"]) || "N/A";
  const name = getRowField(row, ["SKU Name", "NAME", "name"]);
  const url = getRowField(row, ["URL", "url"]);
  const tp = num(row.tp);
  const mrp = num(row.mrp || row.MRP || row.mcp || row.MCP);

  const statusUpper = status.toUpperCase();
  const statusBadgeCls = statusUpper === "CONTINUE"
    ? "badge-success"
    : statusUpper === "DISCONTINUE"
      ? "badge-danger"
      : "badge-neutral";

  metaEl.hidden = false;
  metaEl.innerHTML = `
    <div class="calc-meta-top">
      <span class="font-mono font-bold">
        ${url
          ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="sku-link">${escapeHtml(sku)} <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
          : escapeHtml(sku)
        }
      </span>
      <div class="calc-meta-badges">
        <span class="badge ${isNyri ? "badge-nyri" : "badge-info"}">${escapeHtml(brand)}</span>
        <span class="badge ${statusBadgeCls}">${escapeHtml(status)}</span>
      </div>
    </div>
    ${name ? `<div class="calc-meta-title">${escapeHtml(name)}</div>` : ""}
    <div class="calc-meta-grid">
      <div class="calc-meta-item">
        <div class="calc-meta-label">ERP SKU</div>
        <div class="calc-meta-val font-mono">${escapeHtml(erpSku)}</div>
      </div>
      <div class="calc-meta-item">
        <div class="calc-meta-label">Product Id</div>
        <div class="calc-meta-val font-mono">${escapeHtml(productId)}</div>
      </div>
      <div class="calc-meta-item">
        <div class="calc-meta-label">Channel SKU</div>
        <div class="calc-meta-val font-mono">${escapeHtml(channelSku)}</div>
      </div>
      <div class="calc-meta-item">
        <div class="calc-meta-label">TP / MRP</div>
        <div class="calc-meta-val font-mono">₹${money(tp)} / ₹${money(mrp)}</div>
      </div>
    </div>
    <div class="calc-formula-note ${isNyri ? "nyri" : ""}">
      ${isNyri
        ? "<strong>Nyri Commercials:</strong> 5% GST taxable value · 46% commission · 18% GST on commission · 0.5% TCS · ₹30 dispatch."
        : "<strong>Satrani Commercials:</strong> 5% GST taxable value · 33% commission · 18% GST on commission · ₹88.50 forward (×2) · 0.5% TCS · 1% TDS · 3% marketing · Return CODB (₹177 @ 45%) · ₹35 dispatch."
      }
    </div>
  `;

  emptyEl.hidden = true;
  resultEl.hidden = false;

  if (isNyri) {
    const nyriMaster = solveMasterPricing(tp, mrp, status, true);
    const bigEventRule = nyriMaster.isContinue
      ? "Continue · Target -20%"
      : "Non-Continue · Target -40%";

    resultEl.innerHTML = `
      <div class="calc-result-header">
        <div>
          <h3>${escapeHtml(sku)}</h3>
          <div class="calc-result-sub">
            ${escapeHtml(brand)} · ${escapeHtml(status)} · TP <strong class="font-mono">₹${money(tp)}</strong> · MRP <strong class="font-mono">₹${money(mrp)}</strong>
          </div>
        </div>
        <span class="calc-result-tag nyri">Nyri Fixed Pricing</span>
      </div>

      ${mrp <= 0 ? `<div class="calc-warning-banner">This SKU has no MRP in the source sheet, so TD% displays as 0% and BAU/Event SP default to ₹0.</div>` : ""}

      <div class="nyri-pricing-grid">
        ${renderNyriPricingCard("BAU", "Fixed 55% TD on MRP", nyriMaster.bau)}
        ${renderNyriPricingCard("Event", "Fixed 57% TD on MRP", nyriMaster.event)}
        ${renderNyriPricingCard("Big Event", bigEventRule, nyriMaster.bigEvent, true)}
      </div>
    `;
    return;
  }

  const calc = solveSP(tp, mrp, "BAU", status, String(effectiveTpDiff), String(effectiveTpDiff));
  const bauSp = solveSP(tp, mrp, "BAU", status, null, null).sp;
  const eventSp = solveSP(tp, mrp, "EVENT", status, null, null).sp;
  const bigEventSp = solveSP(tp, mrp, "BIG EVENT", status, null, null).sp;

  const isProfit = calc.tpProfitRs >= 0;
  const profitCls = isProfit ? "profit-pos" : "profit-neg";
  const diffLabel = `${effectiveTpDiff >= 0 ? "+" : ""}${effectiveTpDiff}%`;

  resultEl.innerHTML = `
    <div class="calc-result-header">
      <div>
        <h3>${escapeHtml(sku)}</h3>
        <div class="calc-result-sub">
          Manual TP Diff <strong class="font-mono">${diffLabel}</strong> · Target Payout After CODB: <strong class="font-mono">₹${money(calc.target)}</strong>
        </div>
      </div>
      <span class="calc-result-tag">Satrani Commercials</span>
    </div>

    ${mrp <= 0 ? `<div class="calc-warning-banner">This SKU has no MRP in the source sheet, so TD% displays as 0% and SP is not capped by MRP.</div>` : ""}

    <div class="calc-hero-grid">
      <div class="calc-hero-card primary">
        <div class="calc-hero-label">Selling Price (SP)</div>
        <div class="calc-hero-value">₹${money(calc.sp)}</div>
        <div class="calc-hero-sub">From MRP ₹${money(mrp)}</div>
      </div>
      <div class="calc-hero-card">
        <div class="calc-hero-label">Trade Discount (TD%)</div>
        <div class="calc-hero-value">${calc.td}%</div>
        <div class="calc-hero-sub">${isNyri ? "Rounded TD%" : "Floor TD%"}</div>
      </div>
      <div class="calc-hero-card">
        <div class="calc-hero-label">Payout After CODB</div>
        <div class="calc-hero-value ${profitCls}">₹${money(calc.payoutAfterCODB)}</div>
        <div class="calc-hero-sub">Target ₹${money(calc.target)}</div>
      </div>
      <div class="calc-hero-card ${isProfit ? "profit-card-pos" : "profit-card-neg"}">
        <div class="calc-hero-label">TP Profit</div>
        <div class="calc-hero-value ${profitCls}">₹${money(calc.tpProfitRs)}</div>
        <div class="calc-hero-sub ${profitCls}">${pct(calc.tpProfitPct)}% of TP</div>
      </div>
    </div>

    <div class="calc-modes-strip">
      <div class="calc-mode-pill">
        <span class="calc-mode-pill-label">BAU SP</span>
        <span class="calc-mode-pill-val">₹${money(bauSp)}</span>
      </div>
      <div class="calc-mode-pill">
        <span class="calc-mode-pill-label">Event SP</span>
        <span class="calc-mode-pill-val">₹${money(eventSp)}</span>
      </div>
      <div class="calc-mode-pill">
        <span class="calc-mode-pill-label">Big Event SP</span>
        <span class="calc-mode-pill-val">₹${money(bigEventSp)}</span>
      </div>
    </div>

    <div class="calc-section">
      <div class="calc-section-title">Price &amp; Tax</div>
      <div class="calc-breakdown-grid">
        ${renderCalcItem("TP", `₹${money(tp)}`)}
        ${renderCalcItem("MRP", `₹${money(mrp)}`)}
        ${renderCalcItem("SP", `₹${money(calc.sp)}`, "highlight")}
        ${renderCalcItem("TD%", `${calc.td}%`, "highlight")}
        ${renderCalcItem("Taxable Value", `₹${money(calc.taxableValue)}`)}
        ${renderCalcItem("GST (5%)", `₹${money(calc.gst)}`)}
        ${renderCalcItem("Target TP Diff", diffLabel)}
        ${renderCalcItem("Target Payout", `₹${money(calc.target)}`)}
      </div>
    </div>

    <div class="calc-section">
      <div class="calc-section-title">Marketplace Deductions &amp; Settlement</div>
      <div class="calc-breakdown-grid">
        ${renderCalcItem("Commission", `₹${money(calc.commission)}`)}
        ${renderCalcItem("GST Comm (18%)", `₹${money(calc.gstComm)}`)}
        ${renderCalcItem("Comm Invoice", `₹${money(calc.commInvoice)}`)}
        ${renderCalcItem("Forward", `₹${money(calc.forward)}`)}
        ${renderCalcItem("TCS (0.5%)", `₹${money(calc.tcs)}`)}
        ${renderCalcItem("Bank Settlement", `₹${money(calc.bankSettlement)}`)}
        ${renderCalcItem("TDS", `₹${money(calc.tds)}`)}
        ${renderCalcItem("Final Payout", `₹${money(calc.finalPayout)}`, "highlight")}
      </div>
    </div>

    <div class="calc-section">
      <div class="calc-section-title">CODB &amp; Profit</div>
      <div class="calc-breakdown-grid">
        ${renderCalcItem("Marketing", `₹${money(calc.marketing)}`)}
        ${renderCalcItem("Return Charge", `₹${money(calc.returnCharge)}`)}
        ${renderCalcItem("Return %", `${pct(calc.returnPct)}%`)}
        ${renderCalcItem("Return CODB", `₹${money(calc.returnCODB)}`)}
        ${renderCalcItem("Dispatch", `₹${money(calc.dispatch)}`)}
        ${renderCalcItem("Payout After CODB", `₹${money(calc.payoutAfterCODB)}`, "highlight", profitCls)}
        ${renderCalcItem("TP Profit %", `${pct(calc.tpProfitPct)}%`, "highlight", profitCls)}
        ${renderCalcItem("TP Profit ₹", `₹${money(calc.tpProfitRs)}`, "highlight", profitCls)}
      </div>
    </div>
  `;
}

function runMarginCalculatorFromInputs() {
  const skuInput = document.getElementById("calcSkuInput");
  const diffInput = document.getElementById("calcTpDiffInput");
  const query = skuInput?.value || "";
  const tpDiff = diffInput?.value ?? "0";
  syncCalcPresetHighlight(tpDiff);

  const row = findExactOrBestSku(query);
  selectedCalcRow = row;
  renderMarginCalculator(row, tpDiff);
}

function bindMarginCalculatorEvents() {
  const skuInput = document.getElementById("calcSkuInput");
  const diffInput = document.getElementById("calcTpDiffInput");
  const suggestionsBox = document.getElementById("calcSkuSuggestions");
  const runBtn = document.getElementById("calcRunBtn");
  const clearBtn = document.getElementById("calcClearBtn");

  if (!skuInput || !diffInput) return;

  skuInput.addEventListener("input", () => {
    const val = skuInput.value.trim();
    if (!val) {
      selectedCalcRow = null;
      hideCalcSuggestions();
      renderMarginCalculator(null, diffInput.value);
      return;
    }
    renderCalcSuggestions(val);
    const exact = getValidCatalogRows().find(
      r => getRowField(r, ["sku", "SKU"]).toUpperCase() === val.toUpperCase()
    );
    if (exact) {
      selectedCalcRow = exact;
      renderMarginCalculator(exact, diffInput.value);
    }
  });

  skuInput.addEventListener("keydown", e => {
    if (e.key === "Enter") {
      e.preventDefault();
      hideCalcSuggestions();
      runMarginCalculatorFromInputs();
    } else if (e.key === "Escape") {
      hideCalcSuggestions();
    }
  });

  suggestionsBox?.addEventListener("click", e => {
    const btn = e.target.closest(".calc-suggestion-item");
    if (!btn) return;
    const sku = btn.getAttribute("data-sku") || "";
    skuInput.value = sku;
    hideCalcSuggestions();
    const match = findExactOrBestSku(sku);
    selectedCalcRow = match;
    renderMarginCalculator(match, diffInput.value);
  });

  diffInput.addEventListener("input", () => {
    syncCalcPresetHighlight(diffInput.value);
    if (selectedCalcRow) {
      renderMarginCalculator(selectedCalcRow, diffInput.value);
    } else if (skuInput.value.trim()) {
      runMarginCalculatorFromInputs();
    }
  });

  document.querySelectorAll("#calcPresets .calc-preset-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const diff = btn.getAttribute("data-diff") || "0";
      diffInput.value = diff;
      syncCalcPresetHighlight(diff);
      if (selectedCalcRow) {
        renderMarginCalculator(selectedCalcRow, diff);
      } else if (skuInput.value.trim()) {
        runMarginCalculatorFromInputs();
      }
    });
  });

  runBtn?.addEventListener("click", () => {
    hideCalcSuggestions();
    runMarginCalculatorFromInputs();
  });

  clearBtn?.addEventListener("click", () => {
    skuInput.value = "";
    diffInput.value = "0";
    selectedCalcRow = null;
    hideCalcSuggestions();
    syncCalcPresetHighlight("0");
    renderMarginCalculator(null, "0");
    skuInput.focus();
  });

  document.addEventListener("click", e => {
    if (!e.target.closest(".calc-search-group")) {
      hideCalcSuggestions();
    }
  });

  syncCalcPresetHighlight(diffInput.value);
}

/* ---------------------------- */
/* Init */
/* ---------------------------- */

async function init(forceRefresh = false) {
  setLoaderStatus("Connecting to live pricing catalog...");
  const liveDataText = document.getElementById("liveDataText");
  if (liveDataText) liveDataText.textContent = "Loading catalog...";

  try {
    rawPricingRows = (await loadRows(forceRefresh)) || [];

    const nyriOnly = Boolean(pricingState.nyriOnly);
    const validRows = rawPricingRows.filter(r => {
      const sku = (r.sku || r.SKU || "").trim();
      const tp = parseFloat(r.tp);
      if (!sku || isNaN(tp)) return false;
      const isNyri = isNyriSku(r);
      return nyriOnly ? isNyri : !isNyri;
    });

    if (validRows.length > 0) {
      buildPricingRows();
      isPricingEngineGenerated = true;
      StorageCache.set("pricing_engine_generated", true);

      const btnText = document.getElementById("generatePricesBtnText");
      if (btnText) {
        btnText.textContent = "Re-Generate Prices";
      }
      if (liveDataText) {
        liveDataText.textContent = `${validRows.length.toLocaleString()} SKUs Calculated`;
      }
    }

    populateDropdowns();
    populateMasterStatusDropdown();
    if (!window.__pricingEventsBound) {
      bindEvents();
      window.__pricingEventsBound = true;
    }
    refreshPricingTable(false);
    refreshMasterPricingTable(true);

    setLoaderStatus("Ready!");
    setTimeout(hideLoader, 300);
  } catch (err) {
    console.error("Initialization error:", err);
    setLoaderStatus("Error loading pricing catalog!");
    if (liveDataText) liveDataText.textContent = "Error loading catalog";
    setTimeout(hideLoader, 1000);
  }
}

init();

