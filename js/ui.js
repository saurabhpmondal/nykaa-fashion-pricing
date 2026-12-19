import { money, pct } from "./utils.js";

function profitClass(value) {
  return value >= 0
    ? "profit-pos"
    : "profit-neg";
}

function getStatusBadge(status) {
  const s = String(status || "").trim().toUpperCase();
  if (s === "CONTINUE" || s === "DELIVERED") {
    return `<span class="badge badge-success">${status}</span>`;
  } else if (s === "DISCONTINUE" || s.includes("CANCEL")) {
    return `<span class="badge badge-danger">${status}</span>`;
  } else if (s.includes("RETURN") || s.includes("RTO")) {
    return `<span class="badge badge-warning">${status}</span>`;
  } else if (s === "SHIPPED") {
    return `<span class="badge badge-info">${status}</span>`;
  }
  return `<span class="badge badge-neutral">${status || "N/A"}</span>`;
}

/**
 * Renders Executive KPI Cards in the top summary bar
 */
export function renderExecutiveCards(metrics = {}, pricingRows = []) {
  const kpiRevenue = document.getElementById("kpiRevenue");
  const kpiOrders = document.getElementById("kpiOrders");
  const kpiDelivered = document.getElementById("kpiDelivered");
  const kpiReturns = document.getElementById("kpiReturns");
  const kpiAvgMargin = document.getElementById("kpiAvgMargin");

  if (kpiRevenue) {
    kpiRevenue.textContent = money(metrics.totalGrossRevenue || 0);
  }
  if (kpiOrders) {
    kpiOrders.textContent = (metrics.totalOrders || 0).toLocaleString("en-IN");
  }
  if (kpiDelivered) {
    const rate = (metrics.deliveredRate || 0).toFixed(1);
    kpiDelivered.textContent = `${rate}% (${(metrics.deliveredCount || 0).toLocaleString("en-IN")})`;
  }
  if (kpiReturns) {
    const rate = (metrics.returnedRate || 0).toFixed(1);
    kpiReturns.textContent = `${rate}% (${(metrics.returnedCount || 0).toLocaleString("en-IN")})`;
  }
  if (kpiAvgMargin && pricingRows.length) {
    const totalProfitPct = pricingRows.reduce((acc, r) => acc + (r.tpProfitPct || 0), 0);
    const avgPct = totalProfitPct / pricingRows.length;
    kpiAvgMargin.textContent = pct(avgPct);
    kpiAvgMargin.className = `kpi-val ${profitClass(avgPct)}`;
  }
}

/**
 * Renders Pricing Engine 25-column Data Table
 */
export function renderTable(rows, limit) {
  const body = document.getElementById("tableBody");
  if (!body) return;

  const rowCount = document.getElementById("rowCount");
  const visibleCount = document.getElementById("visibleCount");

  if (!rows || !rows.length) {
    body.innerHTML = `
      <tr>
        <td colspan="31" style="text-align: center; padding: 56px 20px; background: #ffffff;">
          <div style="max-width: 440px; margin: 0 auto; display: flex; flex-direction: column; align-items: center; gap: 10px;">
            <div style="width: 44px; height: 44px; border-radius: 10px; background: #f6f7f9; border: 1px solid #e5e7eb; color: #374151; display: flex; align-items: center; justify-content: center;">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg>
            </div>
            <div style="font-family: var(--font-display); font-size: 16px; font-weight: 700; color: #111827;">Pricing not generated yet</div>
            <div style="font-size: 13px; color: #6b7280; line-height: 1.55;">Click Generate Prices to calculate optimal SP, trade discounts, commissions, taxes, and margins across eligible SKUs.</div>
            <button class="btn-generate-prices trigger-price-engine" style="margin-top: 8px;">
              <span>Generate Prices</span>
            </button>
          </div>
        </td>
      </tr>
    `;
    if (rowCount) rowCount.textContent = "0";
    if (visibleCount) visibleCount.textContent = "0";
    return;
  }

  const visible = rows.slice(0, limit);

  body.innerHTML = visible.map(row => `
    <tr>
      <td class="font-mono text-bold">
        ${row.url
          ? `<a href="${row.url}" target="_blank" rel="noopener" class="sku-link" title="Open product page on Nykaa Fashion">${row.erp_sku} <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
          : row.erp_sku
        }
      </td>
      <td class="font-mono">${row.channel_sku || "N/A"}</td>
      <td class="font-mono">${row.sku}</td>
      <td class="font-mono">${row.product_id || "N/A"}</td>
      <td>${row.brand || "N/A"}</td>
      <td>${getStatusBadge(row.erp_status)}</td>

      <td>${money(row.tp)}</td>
      <td>${money(row.mrp ?? row.mcp)}</td>

      <td class="font-bold">${money(row.sp)}</td>
      <td>${row.td}%</td>

      <td>${money(row.taxableValue)}</td>
      <td>${money(row.gst)}</td>

      <td>${money(row.commission)}</td>
      <td>${money(row.gstComm)}</td>
      <td>${money(row.commInvoice)}</td>

      <td>${money(row.forward)}</td>
      <td>${money(row.tcs)}</td>

      <td>${money(row.bankSettlement)}</td>
      <td>${money(row.tds)}</td>

      <td class="font-bold">${money(row.finalPayout)}</td>

      <td>${money(row.marketing)}</td>

      <td>${money(row.returnCharge)}</td>
      <td>${pct(row.returnPct)}</td>
      <td>${money(row.returnCODB)}</td>

      <td>${money(row.dispatch)}</td>

      <td class="${profitClass(row.tpProfitRs)} font-bold">
        ${money(row.payoutAfterCODB)}
      </td>

      <td class="${profitClass(row.tpProfitRs)} font-bold">
        ${pct(row.tpProfitPct)}
      </td>

      <td class="${profitClass(row.tpProfitRs)} font-bold">
        ${money(row.tpProfitRs)}
      </td>

      <td class="font-bold">${money(row.bauSp ?? 0)}</td>
      <td class="font-bold">${money(row.eventSp ?? 0)}</td>
      <td class="font-bold">${money(row.bigEventSp ?? 0)}</td>
    </tr>
  `).join("");

  if (rowCount) {
    rowCount.textContent = rows.length.toLocaleString("en-IN");
  }

  if (visibleCount) {
    visibleCount.textContent = visible.length.toLocaleString("en-IN");
  }

  const loadMoreBtn = document.getElementById("loadMoreBtn");
  if (loadMoreBtn) {
    loadMoreBtn.style.display = rows.length > limit ? "inline-flex" : "none";
  }
}

/**
 * Renders Sales Log Table
 */
export function renderSalesTable(salesRows = [], limit = 50, skuToPricingMap = new Map()) {
  const body = document.getElementById("salesTableBody");
  if (!body) return;

  const visible = salesRows.slice(0, limit);

  body.innerHTML = visible.map(row => {
    const qty = Math.max(1, parseInt(row.OrderQty || "1", 10));
    const price = parseFloat(row.UnitPrice || "0");
    const total = qty * price;
    const rawSku = (row.SKUCode || "").trim();
    const info = skuToPricingMap.get(rawSku) || {};
    const erpSku = info.erp_sku || rawSku || "N/A";
    const url = info.url || "";

    return `
      <tr>
        <td class="font-mono text-sm">${row.MagentoOrderNo || row.orderno || "N/A"}</td>
        <td class="font-mono text-bold">
          ${url
            ? `<a href="${url}" target="_blank" rel="noopener" class="sku-link" title="Open product page on Nykaa Fashion">${erpSku} <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
            : erpSku
          }
        </td>
        <td>${getStatusBadge(row.Status)}</td>
        <td class="text-right">${qty}</td>
        <td class="text-right">${money(price)}</td>
        <td class="text-right font-bold">${money(total)}</td>
        <td>${row.OrderDate || `${row.date}/${row.month}/${row.year}`}</td>
        <td>${row.State || "N/A"}</td>
      </tr>
    `;
  }).join("");

  const salesCountEl = document.getElementById("salesCount");
  if (salesCountEl) {
    salesCountEl.textContent = salesRows.length.toLocaleString("en-IN");
  }

  const salesLoadMoreBtn = document.getElementById("salesLoadMoreBtn");
  if (salesLoadMoreBtn) {
    salesLoadMoreBtn.style.display = salesRows.length > limit ? "inline-flex" : "none";
  }
}

/**
 * Renders Top Selling SKUs on Executive Overview
 */
export function renderTopSKUsTable(topSKUs = []) {
  const body = document.getElementById("topSKUsTableBody");
  if (!body) return;

  body.innerHTML = topSKUs.map((item, idx) => `
    <tr>
      <td class="font-bold text-center">#${idx + 1}</td>
      <td class="font-mono text-bold">
        ${item.url
          ? `<a href="${item.url}" target="_blank" rel="noopener" class="sku-link" title="Open product page on Nykaa Fashion">${item.erp_sku || item.sku} <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
          : (item.erp_sku || item.sku)
        }
      </td>
      <td class="text-right">${item.ordersCount}</td>
      <td class="text-right">${item.totalUnits}</td>
      <td class="text-right font-bold text-blue">${money(item.totalRevenue)}</td>
    </tr>
  `).join("");
}

/**
 * Renders Master Pricing Table (all 3 modes side-by-side)
 */
export function renderMasterTable(rows = [], limit = 50) {
  const body = document.getElementById("masterTableBody");
  if (!body) return;

  const rowCount = document.getElementById("masterRowCount");
  const visibleCount = document.getElementById("masterVisibleCount");
  const loadMoreBtn = document.getElementById("masterLoadMoreBtn");

  if (!rows || !rows.length) {
    body.innerHTML = `
      <tr>
        <td colspan="24" style="text-align: center; padding: 48px 20px; background: #fafafa; color: #64748b;">
          No SKUs match the current Master Pricing filters.
        </td>
      </tr>
    `;
    if (rowCount) rowCount.textContent = "0";
    if (visibleCount) visibleCount.textContent = "0";
    if (loadMoreBtn) loadMoreBtn.style.display = "none";
    return;
  }

  const visible = rows.slice(0, limit);

  body.innerHTML = visible.map(row => `
    <tr>
      <td class="font-mono text-bold">
        ${row.url
          ? `<a href="${row.url}" target="_blank" rel="noopener" class="sku-link" title="Open product page on Nykaa Fashion">${row.erp_sku} <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
          : row.erp_sku
        }
      </td>
      <td class="font-mono">${row.channel_sku || "N/A"}</td>
      <td class="font-mono">${row.sku}</td>
      <td class="font-mono">${row.product_id || "N/A"}</td>
      <td>${row.brand || "N/A"}</td>
      <td>${getStatusBadge(row.erp_status)}</td>
      <td>
        <span class="badge ${row.isContinue ? "badge-success" : "badge-warning"}">${row.groupLabel}</span>
      </td>
      <td>${money(row.tp)}</td>
      <td>${money(row.mrp)}</td>

      <td class="master-col-start font-mono">${row.bauTargetLabel}</td>
      <td class="font-bold">${money(row.bau.sp)}</td>
      <td>${row.bau.td}%</td>
      <td class="${profitClass(row.bau.tpProfitRs)} font-bold">${pct(row.bau.tpProfitPct)}</td>
      <td class="${profitClass(row.bau.tpProfitRs)}">${money(row.bau.tpProfitRs)}</td>

      <td class="master-col-start font-mono">${row.eventTargetLabel}</td>
      <td class="font-bold">${money(row.event.sp)}</td>
      <td>${row.event.td}%</td>
      <td class="${profitClass(row.event.tpProfitRs)} font-bold">${pct(row.event.tpProfitPct)}</td>
      <td class="${profitClass(row.event.tpProfitRs)}">${money(row.event.tpProfitRs)}</td>

      <td class="master-col-start font-mono">${row.bigEventTargetLabel}</td>
      <td class="font-bold">${money(row.bigEvent.sp)}</td>
      <td>${row.bigEvent.td}%</td>
      <td class="${profitClass(row.bigEvent.tpProfitRs)} font-bold">${pct(row.bigEvent.tpProfitPct)}</td>
      <td class="${profitClass(row.bigEvent.tpProfitRs)}">${money(row.bigEvent.tpProfitRs)}</td>
    </tr>
  `).join("");

  if (rowCount) rowCount.textContent = rows.length.toLocaleString("en-IN");
  if (visibleCount) visibleCount.textContent = visible.length.toLocaleString("en-IN");
  if (loadMoreBtn) loadMoreBtn.style.display = rows.length > limit ? "inline-flex" : "none";
}
