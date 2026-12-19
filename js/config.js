export const CSV_URL = "api/sales-csv";
export const PRICING_CSV_URL = "api/pricing-csv";

export const DIRECT_SALES_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vQkNC483NRAy-kqGlTTMqvq4GsqNgqcxfzj5QkBA77T_8nXTpHhI3V2MQ3LM3A8m79dOeYBKXndNlzF/pub?gid=1492706460&single=true&output=csv";

export const DIRECT_PRICING_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vQkNC483NRAy-kqGlTTMqvq4GsqNgqcxfzj5QkBA77T_8nXTpHhI3V2MQ3LM3A8m79dOeYBKXndNlzF/pub?gid=0&single=true&output=csv";

/* Commercials */
export const GST_RATE = 0.05;

export const COMMISSION_RATE = 0.33;
export const COMMISSION_GST_RATE = 0.18;

export const FORWARD_BASE = 75;
export const FORWARD_GST = 0.18;

export const TCS_RATE = 0.005;
export const TDS_RATE = 0.01;

export const MARKETING_RATE = 0.03;

export const RETURN_CHARGE = 177;
export const RETURN_PERCENT = 45;

export const DISPATCH_COST = 35;

/* Derived */
export const FORWARD_TOTAL =
  FORWARD_BASE + (FORWARD_BASE * FORWARD_GST);

/* Reverse Solve */
export const SOLVER_STEP = 1;
export const SOLVER_MAX = 50000;

/* Pricing Modes */
export const MODE_BAU = "BAU";
export const MODE_EVENT = "EVENT";
export const MODE_BIG_EVENT = "BIG EVENT";

/* Nyri Brand Commercials & Pricing Rules */
export const NYRI_GST_RATE = 0.05;
export const NYRI_COMMISSION_RATE = 0.46;
export const NYRI_COMMISSION_GST_RATE = 0.18;
export const NYRI_TCS_RATE = 0.005;
export const NYRI_DISPATCH_COST = 30;

export const NYRI_BAU_TD = 55;
export const NYRI_EVENT_TD = 57;
export const NYRI_BIG_EVENT_TARGET_PCT = -19;
export const NYRI_BIG_EVENT_CONTINUE_TARGET_PCT = -19;
export const NYRI_BIG_EVENT_NON_CONTINUE_TARGET_PCT = -40;

/* Master Pricing Rules (Separate Tab) */
export const MASTER_CONTINUE_BAU_PCT = 5;
export const MASTER_CONTINUE_EVENT_PCT = -10;
export const MASTER_CONTINUE_BIG_EVENT_PCT = -17;

export const MASTER_NON_CONTINUE_BAU_PCT = -20;
export const MASTER_NON_CONTINUE_EVENT_PCT = -30;
export const MASTER_NON_CONTINUE_BIG_EVENT_PCT = -40;

export const MASTER_NYRI_BIG_EVENT_CONTINUE_PCT = -20;
export const MASTER_NYRI_BIG_EVENT_NON_CONTINUE_PCT = -40;



