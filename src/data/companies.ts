import type { Company, Department } from "@/lib/engine/types";

export const companies: Company[] = [
  { id: "snapdeal", name: "Snapdeal", city: "New Delhi" },
  { id: "unicommerce", name: "Unicommerce", city: "Gurugram" },
  { id: "stellaro", name: "Stellaro", city: "Bengaluru" },
];

export const departments: Department[] = [
  { id: "sd-eng", companyId: "snapdeal", name: "Engineering" },
  { id: "sd-cat", companyId: "snapdeal", name: "Category & Sales" },
  { id: "uc-prod", companyId: "unicommerce", name: "Product & Engineering" },
  { id: "uc-cs", companyId: "unicommerce", name: "Customer Success" },
  { id: "st-fin", companyId: "stellaro", name: "Finance" },
  { id: "st-hr", companyId: "stellaro", name: "People & HR" },
];
