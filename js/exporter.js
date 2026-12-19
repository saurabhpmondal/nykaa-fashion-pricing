import { isNyriSku } from "./filters.js";

function pad(v) {
  return String(v).padStart(2, "0");
}

function getNowParts() {
  const d = new Date();

  const yyyy = d.getFullYear();
  const mm = pad(d.getMonth() + 1);
  const dd = pad(d.getDate());

  const hh = pad(d.getHours());
  const mi = pad(d.getMinutes());

  return {
    date: `${yyyy}-${mm}-${dd}`,
    time: `${hh}:${mi}`,
    stamp: `${yyyy}-${mm}-${dd}-${hh}${mi}`
  };
}

function cleanName(v) {
  return String(v || "all")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_");
}

function targetRule(mode, status, rowTargetPercent, rowTargetRuleLabel) {
  if (rowTargetRuleLabel) {
    return rowTargetRuleLabel;
  }
  if (typeof rowTargetPercent === "number") {
    return rowTargetPercent >= 0 ? `TP+${rowTargetPercent}%` : `TP${rowTargetPercent}%`;
  }
  return `TP`;
}

export function exportRows(
  rows,
  state,
  options = {}
) {
  if (!rows || !rows.length) return;

  const isCombined = Boolean(options.combined);

  const nyriOnly = Boolean(state.nyriOnly);

  const cleanRows =
    rows.filter(
      row => {
        if (String(row.sku || "").trim() === "") return false;
        const isNyri = isNyriSku(row);
        return nyriOnly ? isNyri : !isNyri;
      }
    );

  if (!cleanRows.length) return;

  const now =
    getNowParts();

  const fileName = isCombined
    ? `nykaa_all_${nyriOnly ? "nyri" : "standard"}_${cleanName(state.mode)}_${now.stamp}.csv`
    : nyriOnly
      ? `nykaa_nyri_${cleanName(state.mode)}_${now.stamp}.csv`
      : `nykaa_${cleanName(
          state.mode
        )}_cont_${cleanName(
          state.continueTpDiff
        )}_noncont_${cleanName(
          state.nonContinueTpDiff
        )}_${now.stamp}.csv`;

  const lines = [];

  /* Helper Rows */
  lines.push(
    `"Nykaa Fashion Pricing Engine Export"`
  );
  lines.push(
    `"Export Date","${now.date}"`
  );
  lines.push(
    `"Export Time","${now.time}"`
  );
  lines.push(
    `"Pricing Mode","${state.mode}"`
  );
  if (isCombined && !nyriOnly) {
    lines.push(
      `"Brands Included","Standard SKUs (NYRI Excluded)"`
    );
    lines.push(
      `"Continue TP Diff","${state.continueTpDiff >= 0 ? '+' : ''}${state.continueTpDiff}%"`
    );
    lines.push(
      `"Non-Continue TP Diff","${state.nonContinueTpDiff >= 0 ? '+' : ''}${state.nonContinueTpDiff}%"`
    );
  } else if (isCombined && nyriOnly) {
    lines.push(
      `"Brands Included","NYRI SKUs Only"`
    );
    lines.push(
      `"Nyri Rule","BAU 55% TD / Event 57% TD / Big Event Cont -19% & Non-Cont -40%"`
    );
  } else if (nyriOnly) {
    const nyriRuleDesc =
      state.mode === "BAU"
        ? "Fixed TD 55% on MRP"
        : state.mode === "EVENT"
          ? "Fixed TD 57% on MRP"
          : "Continue TP -19% / Non-Continue TP -40% (Derived Rounded TD%)";
    lines.push(
      `"Pricing Logic","NYRI Brand Logic (Comm 46%, Comm GST 18%, TCS 0.5%, Dispatch ₹30)"`
    );
    lines.push(
      `"Nyri Rule","${nyriRuleDesc}"`
    );
  } else {
    lines.push(
      `"Continue TP Diff","${state.continueTpDiff >= 0 ? '+' : ''}${state.continueTpDiff}%"`
    );
    lines.push(
      `"Non-Continue TP Diff","${state.nonContinueTpDiff >= 0 ? '+' : ''}${state.nonContinueTpDiff}%"`
    );
  }
  lines.push(
    `"NYRI Filter","${nyriOnly ? 'NYRI SKUs Only' : 'Standard SKUs (NYRI Excluded)'}"`
  );
  lines.push(
    `"Status Filter","${state.status || "ALL"}"`
  );
  lines.push(
    `"Search Filter","${state.search || "All"}"`
  );
  lines.push(
    `"Rows Exported","${cleanRows.length}"`
  );
  lines.push("");

  /* Headers */
  lines.push([
    "ERP SKU",
    "Channel SKU",
    "SKU",
    "Product Id",
    "Brand",
    "Status",
    "Target Rule",
    "TP",
    "MRP",
    "SP",
    "TD%",
    "Taxable Value",
    "GST",
    "Commission",
    "GST Comm",
    "Comm Invoice",
    "Forward",
    "TCS",
    "Bank Settlement",
    "TDS",
    "Final Payout",
    "Marketing",
    "Return Charge",
    "Return%",
    "Return CODB",
    "Dispatch",
    "Payout After CODB",
    "TP Profit %",
    "TP Profit ₹",
    "BAU SP",
    "Event SP",
    "Big Event SP"
  ].map(v => `"${v}"`).join(","));

  /* Data Rows */
  cleanRows.forEach(row => {
    lines.push([
      row.erp_sku,
      row.channel_sku,
      row.sku,
      row.product_id || "",
      row.brand,
      row.erp_status,
      targetRule(
        state.mode,
        row.erp_status,
        row.targetPercent,
        row.targetRuleLabel
      ),
      row.tp,
      row.mrp ?? row.mcp,
      row.sp,
      row.td,
      row.taxableValue,
      row.gst,
      row.commission,
      row.gstComm,
      row.commInvoice,
      row.forward,
      row.tcs,
      row.bank_settlement || row.bankSettlement,
      row.tds,
      row.finalPayout,
      row.marketing,
      row.returnCharge,
      row.returnPct,
      row.returnCODB,
      row.dispatch,
      row.payoutAfterCODB,
      row.tpProfitPct,
      row.tpProfitRs,
      row.bauSp ?? "",
      row.eventSp ?? "",
      row.bigEventSp ?? ""
    ]
      .map(v => `"${v}"`)
      .join(","));
  });

  const csv =
    lines.join("\n");

  const blob =
    new Blob(
      [csv],
      {
        type:
          "text/csv;charset=utf-8;"
      }
    );

  const url =
    URL.createObjectURL(blob);

  const a =
    document.createElement("a");

  a.href = url;
  a.download = fileName;

  document.body.appendChild(a);
  a.click();
  a.remove();

  URL.revokeObjectURL(url);
}

/* ----------------------------- */
/* Master Pricing CSV Export */
/* ----------------------------- */

export function exportMasterRows(rows, state) {
  if (!rows || !rows.length) return;

  const nyriOnly = Boolean(state.nyriOnly);
  const cleanRows = rows.filter(row => {
    if (String(row.sku || "").trim() === "") return false;
    const isNyri = isNyriSku(row);
    return nyriOnly ? isNyri : !isNyri;
  });

  if (!cleanRows.length) return;

  const now = getNowParts();
  const fileName = `nykaa_master_pricing_${nyriOnly ? "nyri" : "standard"}_${now.stamp}.csv`;

  const lines = [];
  lines.push(`"Nykaa Fashion Master Pricing Export"`);
  lines.push(`"Export Date","${now.date}"`);
  lines.push(`"Export Time","${now.time}"`);
  if (nyriOnly) {
    lines.push(`"Scope","NYRI SKUs Only"`);
    lines.push(`"Nyri Rules","BAU Fixed 55% TD | Event Fixed 57% TD | Big Event Continue -20% / Non-Continue -40%"`);
  } else {
    lines.push(`"Scope","Standard SKUs (NYRI Excluded)"`);
    lines.push(`"Continue Rules","BAU +5% | Event -10% | Big Event -17%"`);
    lines.push(`"Non-Continue Rules","BAU -20% | Event -30% | Big Event -40% (Any status other than CONTINUE)"`);
  }
  lines.push(`"Status Filter","${state.status || "ALL"}"`);
  lines.push(`"Search Filter","${state.search || "All"}"`);
  lines.push(`"Rows Exported","${cleanRows.length}"`);
  lines.push("");

  lines.push([
    "ERP SKU",
    "Channel SKU",
    "SKU",
    "Product Id",
    "Brand",
    "Status",
    "Pricing Group",
    "TP",
    "MRP",
    "BAU Target",
    "BAU SP",
    "BAU TD%",
    "BAU Profit %",
    "BAU Profit ₹",
    "Event Target",
    "Event SP",
    "Event TD%",
    "Event Profit %",
    "Event Profit ₹",
    "Big Event Target",
    "Big Event SP",
    "Big Event TD%",
    "Big Event Profit %",
    "Big Event Profit ₹"
  ].map(v => `"${v}"`).join(","));

  cleanRows.forEach(row => {
    lines.push([
      row.erp_sku,
      row.channel_sku,
      row.sku,
      row.product_id || "",
      row.brand,
      row.erp_status,
      row.groupLabel,
      row.tp,
      row.mrp,
      row.bauTargetLabel,
      row.bau.sp,
      row.bau.td,
      row.bau.tpProfitPct,
      row.bau.tpProfitRs,
      row.eventTargetLabel,
      row.event.sp,
      row.event.td,
      row.event.tpProfitPct,
      row.event.tpProfitRs,
      row.bigEventTargetLabel,
      row.bigEvent.sp,
      row.bigEvent.td,
      row.bigEvent.tpProfitPct,
      row.bigEvent.tpProfitRs
    ].map(v => `"${v}"`).join(","));
  });

  const csv = lines.join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}