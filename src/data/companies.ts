import type { Company, Department } from "@/lib/engine/types";

// hrPartnerId: Deepak Sinha (e27) covers Snapdeal, Varun Thakur (e29) Unicommerce, Shalini Kapoor (e26) Stellaro.
export const companies: Company[] = [
  { id: "snapdeal", name: "Snapdeal", city: "New Delhi", hrPartnerId: "e27" },
  { id: "unicommerce", name: "Unicommerce", city: "Gurugram", hrPartnerId: "e29" },
  { id: "stellaro", name: "Stellaro", city: "Bengaluru", hrPartnerId: "e26" },
];

export const departments: Department[] = [
  { id: "sd-eng", companyId: "snapdeal", name: "Engineering" },
  { id: "sd-cat", companyId: "snapdeal", name: "Category & Sales" },
  { id: "uc-prod", companyId: "unicommerce", name: "Product & Engineering" },
  { id: "uc-cs", companyId: "unicommerce", name: "Customer Success" },
  { id: "st-fin", companyId: "stellaro", name: "Finance" },
  { id: "st-hr", companyId: "stellaro", name: "People & HR" },
];
