// SYNTHETIC Uniware-style order forecast feed (read-only), per warehouse and shift. Not real order data.
export interface OpsForecastRow {
  warehouse: string;
  date: string;
  shift: "morning" | "evening" | "night";
  forecastOrders: number;
  /** Orders one picker handles per shift (assumption for the demo). */
  ordersPerPicker: number;
  staffed: number;
}

export const OPS_FEED_LABEL = "SIMULATED Uniware-style forecast feed (synthetic, read-only)";

export const OPS_FORECAST: OpsForecastRow[] = [
  { warehouse: "Gurugram WH-1", date: "2026-12-26", shift: "morning", forecastOrders: 9600, ordersPerPicker: 400, staffed: 18 },
  { warehouse: "Gurugram WH-1", date: "2026-12-26", shift: "evening", forecastOrders: 8800, ordersPerPicker: 400, staffed: 16 },
  { warehouse: "Gurugram WH-1", date: "2026-12-26", shift: "night", forecastOrders: 3200, ordersPerPicker: 400, staffed: 8 },
  { warehouse: "Bengaluru WH-2", date: "2026-12-26", shift: "morning", forecastOrders: 5200, ordersPerPicker: 400, staffed: 14 },
  { warehouse: "Bengaluru WH-2", date: "2026-12-26", shift: "evening", forecastOrders: 4400, ordersPerPicker: 400, staffed: 11 },
  { warehouse: "Bengaluru WH-2", date: "2026-12-26", shift: "night", forecastOrders: 1600, ordersPerPicker: 400, staffed: 4 },
];
