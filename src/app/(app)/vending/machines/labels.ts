export const STATUS_TONE = { in_storage: undefined, deployed: "success", maintenance: "warning", sold: "primary", retired: undefined } as const;
export const STATUS_LABEL = { in_storage: "In storage", deployed: "Placed", maintenance: "Maintenance", sold: "Sold", retired: "Retired" } as const;
export const KIND_LABEL: Record<string, string> = { snack: "Snack", drink: "Drink", combo: "Snack & drink combo", coffee: "Coffee", fresh_food: "Fresh food", rental_kiosk: "Rental kiosk (e.g. power banks)", other: "Other" };
