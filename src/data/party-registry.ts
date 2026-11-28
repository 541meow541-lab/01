/**
 * 全台灣政黨與地方議會政團視覺識別註冊表（Phase 3）
 *
 * - 收錄台灣全數現役主要政黨、第三勢力政黨、中小政黨與常見地方議會政團
 * - 智慧模糊比對 `getPartyStyle(partyName)`：自動正規化「臺/台」、全稱、簡稱、別名與黨團後綴
 * - 遇到未收錄之冷門小黨或新設地方政團時，依名稱雜湊產生穩定且高對比的專屬色票與核心字徽章
 */

export interface PartyVisualSpec {
  /** 正規化後的政黨／政團標準全稱 */
  canonicalName: string;
  /** 簡稱（供節點或篩選標籤使用） */
  shortName: string;
  /** 1–2 字核心識別字（無正式公開黨徽時呈現） */
  monogram: string;
  /** 正式公開黨徽站內快取路徑（僅使用網路公開正式黨徽，無則留空） */
  emblemUrl: string;
  /** 主視覺色（卡片頂部色條、高亮邊框、連線色） */
  accentHex: string;
  /** 徽章圓點色 */
  dotHex: string;
  /** 淺色膠囊背景色 */
  bgHex: string;
  /** 高對比文字色 */
  textHex: string;
  /** 膠囊邊框色 */
  borderHex: string;
  /** 徽章頭像背景漸層或底色 */
  badgeBgHex: string;
  /** 徽章頭像文字色（針對黃底如時代力量／新黨改用深黑字確保高對比） */
  badgeTextHex: string;
  /** Tailwind 膠囊樣式 */
  badgeClass: string;
  /** Tailwind 圓點樣式 */
  dotClass: string;
  /** 是否屬於地方政團或無黨籍類別 */
  isLocalCaucus?: boolean;
  /** 別名與常見縮寫（供智慧模糊比對） */
  aliases: string[];
}

export const PARTY_REGISTRY: PartyVisualSpec[] = [
  // ======================== 主要與國會政黨 ========================
  {
    canonicalName: "民主進步黨",
    shortName: "民進黨",
    monogram: "民",
    emblemUrl: "/emblems/ly-caucus-dpp.svg",
    accentHex: "#1B9431",
    dotHex: "#1B9431",
    bgHex: "#f0fdf4",
    textHex: "#166534",
    borderHex: "#bbf7d0",
    badgeBgHex: "#1B9431",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
    dotClass: "bg-[#1B9431]",
    aliases: ["民進黨", "民主進步黨團", "民進黨團", "DPP"],
  },
  {
    canonicalName: "中國國民黨",
    shortName: "國民黨",
    monogram: "國",
    emblemUrl: "/emblems/ly-caucus-kmt.svg",
    accentHex: "#000095",
    dotHex: "#000095",
    bgHex: "#eff6ff",
    textHex: "#1e3a8a",
    borderHex: "#bfdbfe",
    badgeBgHex: "#000095",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-blue-50 text-blue-900 ring-blue-700/20",
    dotClass: "bg-[#000095]",
    aliases: ["國民黨", "中國國民黨團", "國民黨團", "KMT"],
  },
  {
    canonicalName: "台灣民眾黨",
    shortName: "民眾黨",
    monogram: "眾",
    emblemUrl: "/emblems/ly-caucus-tpp.svg",
    accentHex: "#0d9488",
    dotHex: "#28C8C8",
    bgHex: "#f0fdfa",
    textHex: "#115e59",
    borderHex: "#99f6e4",
    badgeBgHex: "#28C8C8",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-teal-50 text-teal-800 ring-teal-600/20",
    dotClass: "bg-[#28C8C8]",
    aliases: ["民眾黨", "臺灣民眾黨", "民眾黨團", "TPP"],
  },

  // ======================== 第三勢力與現役大小政黨 ========================
  {
    canonicalName: "時代力量",
    shortName: "時代力量",
    monogram: "時",
    emblemUrl: "",
    accentHex: "#EAB308",
    dotHex: "#CA8A04",
    bgHex: "#fefce8",
    textHex: "#18181b",
    borderHex: "#facc15",
    badgeBgHex: "#F9BE00",
    badgeTextHex: "#18181b",
    badgeClass: "bg-yellow-50 text-zinc-900 ring-yellow-500/40",
    dotClass: "bg-yellow-500",
    aliases: ["時力", "時代力量黨團", "NPP"],
  },
  {
    canonicalName: "台灣基進",
    shortName: "台灣基進",
    monogram: "基",
    emblemUrl: "",
    accentHex: "#A73F24",
    dotHex: "#A73F24",
    bgHex: "#fef2f2",
    textHex: "#7f1d1d",
    borderHex: "#fecaca",
    badgeBgHex: "#A73F24",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-red-50 text-red-900 ring-red-700/25",
    dotClass: "bg-[#A73F24]",
    aliases: ["基進黨", "基進側翼", "臺灣基進", "TSP"],
  },
  {
    canonicalName: "親民黨",
    shortName: "親民黨",
    monogram: "親",
    emblemUrl: "",
    accentHex: "#F97316",
    dotHex: "#EA580C",
    bgHex: "#fff7ed",
    textHex: "#9a3412",
    borderHex: "#fed7aa",
    badgeBgHex: "#FF6310",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-orange-50 text-orange-900 ring-orange-600/25",
    dotClass: "bg-orange-500",
    aliases: ["親民黨團", "PFP"],
  },
  {
    canonicalName: "新黨",
    shortName: "新黨",
    monogram: "新",
    emblemUrl: "",
    accentHex: "#D97706",
    dotHex: "#EAB308",
    bgHex: "#fffbeb",
    textHex: "#92400e",
    borderHex: "#fde68a",
    badgeBgHex: "#FACC15",
    badgeTextHex: "#1f2937",
    badgeClass: "bg-amber-50 text-amber-900 ring-amber-500/30",
    dotClass: "bg-amber-500",
    aliases: ["新黨黨團", "CNP", "NP"],
  },
  {
    canonicalName: "社會民主黨",
    shortName: "社民黨",
    monogram: "社",
    emblemUrl: "",
    accentHex: "#DB2777",
    dotHex: "#DB2777",
    bgHex: "#fdf2f8",
    textHex: "#9d174d",
    borderHex: "#fbcfe8",
    badgeBgHex: "#E11D74",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-pink-50 text-pink-800 ring-pink-600/25",
    dotClass: "bg-pink-600",
    aliases: ["社民黨", "SDP"],
  },
  {
    canonicalName: "台灣綠黨",
    shortName: "綠黨",
    monogram: "綠",
    emblemUrl: "",
    accentHex: "#4D9E3F",
    dotHex: "#4D9E3F",
    bgHex: "#f7fee7",
    textHex: "#365314",
    borderHex: "#bef264",
    badgeBgHex: "#4D9E3F",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-lime-50 text-lime-900 ring-lime-600/25",
    dotClass: "bg-lime-600",
    aliases: ["綠黨", "臺灣綠黨", "GPT"],
  },
  {
    canonicalName: "台灣團結聯盟",
    shortName: "台聯",
    monogram: "聯",
    emblemUrl: "",
    accentHex: "#A16207",
    dotHex: "#A16207",
    bgHex: "#fefce8",
    textHex: "#713f12",
    borderHex: "#fde047",
    badgeBgHex: "#B4690E",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-amber-50 text-amber-950 ring-amber-700/25",
    dotClass: "bg-amber-700",
    aliases: ["台聯", "臺聯", "臺灣團結聯盟", "TSU"],
  },
  {
    canonicalName: "勞動黨",
    shortName: "勞動黨",
    monogram: "勞",
    emblemUrl: "",
    accentHex: "#B91C1C",
    dotHex: "#B91C1C",
    bgHex: "#fef2f2",
    textHex: "#991b1b",
    borderHex: "#fca5a5",
    badgeBgHex: "#B91C1C",
    badgeTextHex: "#FEF08A",
    badgeClass: "bg-red-50 text-red-800 ring-red-600/25",
    dotClass: "bg-red-700",
    aliases: ["勞動黨團", "LP"],
  },
  {
    canonicalName: "無黨團結聯盟",
    shortName: "無盟",
    monogram: "盟",
    emblemUrl: "",
    accentHex: "#9D174D",
    dotHex: "#9D174D",
    bgHex: "#fdf2f8",
    textHex: "#831843",
    borderHex: "#f9a8d4",
    badgeBgHex: "#9D174D",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-fuchsia-50 text-fuchsia-900 ring-fuchsia-700/25",
    dotClass: "bg-pink-800",
    aliases: ["無盟", "無黨團結聯盟黨團", "NPSU"],
  },
  {
    canonicalName: "小民參政歐巴桑聯盟",
    shortName: "小歐盟",
    monogram: "歐",
    emblemUrl: "",
    accentHex: "#EA580C",
    dotHex: "#F97316",
    bgHex: "#fff7ed",
    textHex: "#9a3412",
    borderHex: "#fdba74",
    badgeBgHex: "#EA580C",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-orange-50 text-orange-800 ring-orange-600/25",
    dotClass: "bg-orange-600",
    aliases: ["歐巴桑聯盟", "小歐盟", "OBSN"],
  },
  {
    canonicalName: "台灣維新",
    shortName: "台灣維新",
    monogram: "維",
    emblemUrl: "",
    accentHex: "#0F766E",
    dotHex: "#0F766E",
    bgHex: "#f0fdfa",
    textHex: "#134e4a",
    borderHex: "#5eead4",
    badgeBgHex: "#0F766E",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-teal-50 text-teal-900 ring-teal-700/25",
    dotClass: "bg-teal-700",
    aliases: ["維新黨", "臺灣維新"],
  },
  {
    canonicalName: "中華統一促進黨",
    shortName: "統促黨",
    monogram: "統",
    emblemUrl: "",
    accentHex: "#7F1D1D",
    dotHex: "#7F1D1D",
    bgHex: "#fef2f2",
    textHex: "#7f1d1d",
    borderHex: "#fecaca",
    badgeBgHex: "#7F1D1D",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-red-100/70 text-red-950 ring-red-800/25",
    dotClass: "bg-red-900",
    aliases: ["統促黨", "CUPP"],
  },
  {
    canonicalName: "正神名黨",
    shortName: "正神名黨",
    monogram: "正",
    emblemUrl: "",
    accentHex: "#B45309",
    dotHex: "#D97706",
    bgHex: "#fffbeb",
    textHex: "#78350f",
    borderHex: "#fcd34d",
    badgeBgHex: "#B45309",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-amber-50 text-amber-900 ring-amber-700/25",
    dotClass: "bg-amber-600",
    aliases: ["正神名"],
  },
  {
    canonicalName: "台灣進步黨",
    shortName: "台灣進步黨",
    monogram: "進",
    emblemUrl: "",
    accentHex: "#059669",
    dotHex: "#059669",
    bgHex: "#ecfdf5",
    textHex: "#065f46",
    borderHex: "#a7f3d0",
    badgeBgHex: "#059669",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-emerald-50 text-emerald-900 ring-emerald-700/20",
    dotClass: "bg-emerald-600",
    aliases: ["臺灣進步黨"],
  },
  {
    canonicalName: "金色力量黨",
    shortName: "金色力量",
    monogram: "金",
    emblemUrl: "",
    accentHex: "#CA8A04",
    dotHex: "#CA8A04",
    bgHex: "#fefce8",
    textHex: "#854d0e",
    borderHex: "#fde047",
    badgeBgHex: "#CA8A04",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-yellow-50 text-yellow-900 ring-yellow-600/25",
    dotClass: "bg-yellow-600",
    aliases: ["金色力量"],
  },
  {
    canonicalName: "人民民主黨",
    shortName: "人民民主黨",
    monogram: "人",
    emblemUrl: "",
    accentHex: "#BE123C",
    dotHex: "#BE123C",
    bgHex: "#fff1f2",
    textHex: "#9f1239",
    borderHex: "#fecdd3",
    badgeBgHex: "#BE123C",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-rose-50 text-rose-900 ring-rose-600/25",
    dotClass: "bg-rose-700",
    aliases: ["人陣", "人民民主陣線"],
  },
  {
    canonicalName: "台灣動物保護黨",
    shortName: "動保黨",
    monogram: "動",
    emblemUrl: "",
    accentHex: "#16A34A",
    dotHex: "#16A34A",
    bgHex: "#f0fdf4",
    textHex: "#14532d",
    borderHex: "#86efac",
    badgeBgHex: "#16A34A",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-green-50 text-green-900 ring-green-600/20",
    dotClass: "bg-green-600",
    aliases: ["動保黨", "臺灣動物保護黨"],
  },
  {
    canonicalName: "中國民眾黨",
    shortName: "中國民眾黨",
    monogram: "民",
    emblemUrl: "",
    accentHex: "#2563EB",
    dotHex: "#2563EB",
    bgHex: "#eff6ff",
    textHex: "#1e40af",
    borderHex: "#bfdbfe",
    badgeBgHex: "#2563EB",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-blue-50 text-blue-800 ring-blue-600/20",
    dotClass: "bg-blue-600",
    aliases: [],
  },

  // ======================== 地方議會常見政團與無黨籍 ========================
  {
    canonicalName: "無黨籍",
    shortName: "無黨籍",
    monogram: "無",
    emblemUrl: "",
    accentHex: "#475569",
    dotHex: "#64748b",
    bgHex: "#f1f5f9",
    textHex: "#334155",
    borderHex: "#cbd5e1",
    badgeBgHex: "#475569",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-slate-100 text-slate-700 ring-slate-500/20",
    dotClass: "bg-slate-500",
    isLocalCaucus: true,
    aliases: ["無", "無黨", "無黨籍及未經政黨推薦", "未經政黨推薦", "獨立"],
  },
  {
    canonicalName: "無黨籍聯盟",
    shortName: "無黨聯盟",
    monogram: "無",
    emblemUrl: "",
    accentHex: "#475569",
    dotHex: "#475569",
    bgHex: "#f1f5f9",
    textHex: "#334155",
    borderHex: "#94a3b8",
    badgeBgHex: "#334155",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-slate-100 text-slate-800 ring-slate-600/25",
    dotClass: "bg-slate-600",
    isLocalCaucus: true,
    aliases: ["無黨聯盟", "無黨籍聯盟政團", "無黨團結政團"],
  },
  {
    canonicalName: "超黨派聯盟",
    shortName: "超黨派",
    monogram: "超",
    emblemUrl: "",
    accentHex: "#4F46E5",
    dotHex: "#4F46E5",
    bgHex: "#eef2ff",
    textHex: "#3730a3",
    borderHex: "#c7d2fe",
    badgeBgHex: "#4F46E5",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-indigo-50 text-indigo-800 ring-indigo-600/25",
    dotClass: "bg-indigo-600",
    isLocalCaucus: true,
    aliases: ["超黨派", "超黨派政團"],
  },
  {
    canonicalName: "在野聯盟",
    shortName: "在野聯盟",
    monogram: "野",
    emblemUrl: "",
    accentHex: "#7C3AED",
    dotHex: "#7C3AED",
    bgHex: "#f5f3ff",
    textHex: "#5b21b6",
    borderHex: "#ddd6fe",
    badgeBgHex: "#7C3AED",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-violet-50 text-violet-800 ring-violet-600/25",
    dotClass: "bg-violet-600",
    isLocalCaucus: true,
    aliases: ["在野大聯盟", "在野問政聯盟"],
  },
];

/**
 * 專供未列於註冊表之冷門小黨或新設地方政團使用的高對比可及性色盤（12 組）
 */
const DYNAMIC_HASH_PALETTE: Array<{
  accentHex: string;
  dotHex: string;
  bgHex: string;
  textHex: string;
  borderHex: string;
  badgeBgHex: string;
  badgeTextHex: string;
  badgeClass: string;
  dotClass: string;
}> = [
  {
    accentHex: "#0284c7",
    dotHex: "#0284c7",
    bgHex: "#f0f9ff",
    textHex: "#075985",
    borderHex: "#bae6fd",
    badgeBgHex: "#0284c7",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-sky-50 text-sky-800 ring-sky-600/25",
    dotClass: "bg-sky-600",
  },
  {
    accentHex: "#7c3aed",
    dotHex: "#7c3aed",
    bgHex: "#f5f3ff",
    textHex: "#5b21b6",
    borderHex: "#ddd6fe",
    badgeBgHex: "#7c3aed",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-violet-50 text-violet-800 ring-violet-600/25",
    dotClass: "bg-violet-600",
  },
  {
    accentHex: "#0f766e",
    dotHex: "#0f766e",
    bgHex: "#f0fdfa",
    textHex: "#115e59",
    borderHex: "#99f6e4",
    badgeBgHex: "#0f766e",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-teal-50 text-teal-800 ring-teal-600/25",
    dotClass: "bg-teal-700",
  },
  {
    accentHex: "#c026d3",
    dotHex: "#c026d3",
    bgHex: "#fdf4ff",
    textHex: "#86198f",
    borderHex: "#f5d0fe",
    badgeBgHex: "#c026d3",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-fuchsia-50 text-fuchsia-800 ring-fuchsia-600/25",
    dotClass: "bg-fuchsia-600",
  },
  {
    accentHex: "#b45309",
    dotHex: "#b45309",
    bgHex: "#fffbeb",
    textHex: "#92400e",
    borderHex: "#fde68a",
    badgeBgHex: "#b45309",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-amber-50 text-amber-800 ring-amber-600/25",
    dotClass: "bg-amber-700",
  },
  {
    accentHex: "#4f46e5",
    dotHex: "#4f46e5",
    bgHex: "#eef2ff",
    textHex: "#3730a3",
    borderHex: "#c7d2fe",
    badgeBgHex: "#4f46e5",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-indigo-50 text-indigo-800 ring-indigo-600/25",
    dotClass: "bg-indigo-600",
  },
  {
    accentHex: "#059669",
    dotHex: "#059669",
    bgHex: "#ecfdf5",
    textHex: "#065f46",
    borderHex: "#a7f3d0",
    badgeBgHex: "#059669",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-emerald-50 text-emerald-800 ring-emerald-600/25",
    dotClass: "bg-emerald-600",
  },
  {
    accentHex: "#9333ea",
    dotHex: "#9333ea",
    bgHex: "#faf5ff",
    textHex: "#6b21a8",
    borderHex: "#e9d5ff",
    badgeBgHex: "#9333ea",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-purple-50 text-purple-800 ring-purple-600/25",
    dotClass: "bg-purple-600",
  },
  {
    accentHex: "#0891b2",
    dotHex: "#0891b2",
    bgHex: "#ecfeff",
    textHex: "#155e75",
    borderHex: "#a5f3fc",
    badgeBgHex: "#0891b2",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-cyan-50 text-cyan-800 ring-cyan-600/25",
    dotClass: "bg-cyan-600",
  },
  {
    accentHex: "#65a30d",
    dotHex: "#65a30d",
    bgHex: "#f7fee7",
    textHex: "#3f6212",
    borderHex: "#d9f99d",
    badgeBgHex: "#65a30d",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-lime-50 text-lime-800 ring-lime-600/25",
    dotClass: "bg-lime-600",
  },
  {
    accentHex: "#be185d",
    dotHex: "#be185d",
    bgHex: "#fdf2f8",
    textHex: "#9d174d",
    borderHex: "#fbcfe8",
    badgeBgHex: "#be185d",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-pink-50 text-pink-800 ring-pink-600/25",
    dotClass: "bg-pink-700",
  },
  {
    accentHex: "#1d4ed8",
    dotHex: "#1d4ed8",
    bgHex: "#eff6ff",
    textHex: "#1e40af",
    borderHex: "#bfdbfe",
    badgeBgHex: "#1d4ed8",
    badgeTextHex: "#ffffff",
    badgeClass: "bg-blue-50 text-blue-800 ring-blue-600/25",
    dotClass: "bg-blue-700",
  },
];

function normalizePartyKey(raw: string): string {
  return raw
    .trim()
    .replaceAll("臺", "台")
    .replace(/^黨籍[:：]\s*/, "")
    .replace(/\s+/g, "")
    .replace(/(立法院黨團|議會黨團|黨團|政團|籍)$/, "");
}

function hashStringFNV1a(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function extractCoreMonogram(partyName: string): string {
  const cleaned = partyName
    .trim()
    .replace(/^(台灣|臺灣|中華|中華民國|中國)/, "")
    .replace(/(政黨|聯盟|黨團|政團|黨)$/, "")
    .trim();
  if (cleaned.length > 0) return cleaned.slice(0, 1);
  return partyName.trim().slice(0, 1) || "政";
}

// 預先建立正規化鍵值索引與查詢快取
const exactIndex = new Map<string, PartyVisualSpec>();
for (const spec of PARTY_REGISTRY) {
  exactIndex.set(normalizePartyKey(spec.canonicalName), spec);
  exactIndex.set(normalizePartyKey(spec.shortName), spec);
  for (const alias of spec.aliases) {
    exactIndex.set(normalizePartyKey(alias), spec);
  }
}

const resolvedCache = new Map<string, PartyVisualSpec>();

/**
 * 智慧模糊比對並回傳政黨／地方政團視覺樣式：
 * 1. 先查標準名稱與別名索引（自動相容「臺/台」、縮寫、黨團後綴）
 * 2. 再進行關鍵字包含比對
 * 3. 若為未收錄之新政黨／冷門小黨／地方政團，依黨名雜湊計算穩定高對比專屬配色與核心字徽章
 */
export function getPartyStyle(partyName?: string | null): PartyVisualSpec {
  const raw = (partyName ?? "").trim();
  if (!raw) {
    return exactIndex.get("無黨")!;
  }

  const cached = resolvedCache.get(raw);
  if (cached) return cached;

  const key = normalizePartyKey(raw);
  if (!key) {
    return exactIndex.get("無黨")!;
  }

  // 1. 精準鍵值命中
  const exact = exactIndex.get(key);
  if (exact) {
    resolvedCache.set(raw, exact);
    return exact;
  }

  // 2. 模糊包含比對（長鍵優先避免短字誤判）
  let fuzzyMatch: PartyVisualSpec | null = null;
  let bestScore = 0;
  for (const [registeredKey, spec] of exactIndex.entries()) {
    if (registeredKey.length < 2) continue;
    if (key.includes(registeredKey) || registeredKey.includes(key)) {
      const score = Math.min(key.length, registeredKey.length);
      if (score > bestScore) {
        bestScore = score;
        fuzzyMatch = spec;
      }
    }
  }
  if (fuzzyMatch) {
    resolvedCache.set(raw, fuzzyMatch);
    return fuzzyMatch;
  }

  // 3. 確定性雜湊產生穩定專屬高對比配色（絕不回傳破圖或預設單調紅框）
  const idx = hashStringFNV1a(key) % DYNAMIC_HASH_PALETTE.length;
  const palette = DYNAMIC_HASH_PALETTE[idx];
  const dynamicSpec: PartyVisualSpec = {
    canonicalName: raw,
    shortName: raw.length > 6 ? raw.slice(0, 6) : raw,
    monogram: extractCoreMonogram(raw),
    emblemUrl: "",
    ...palette,
    isLocalCaucus: /(聯盟|政團|連線|問政)/.test(raw),
    aliases: [],
  };

  resolvedCache.set(raw, dynamicSpec);
  return dynamicSpec;
}

/** 將異體字或縮寫正規化為標準政黨名稱（供資料庫入庫與篩選器聚合使用） */
export function normalizePartyName(partyName?: string | null): string {
  const raw = (partyName ?? "").trim();
  if (!raw || raw === "-" || raw === "無") return "無黨籍";
  const spec = getPartyStyle(raw);
  return spec.canonicalName;
}
