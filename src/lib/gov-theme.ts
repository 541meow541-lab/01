import type {
  GovCategory,
  GovOfficialNode,
  PartyAffiliation,
} from "@/data/tw-central-gov";
import {
  getPartyStyle as resolvePartySpec,
  normalizePartyName,
  type PartyVisualSpec,
} from "@/data/party-registry";

export { normalizePartyName };
export type PartyStyle = PartyVisualSpec;

export interface BranchTheme {
  accentHex: string;
  softBgHex: string;
  textHex: string;
  badgeClass: string;
  dotClass: string;
  ringClass: string;
  avatarBgClass: string;
  avatarBgHex?: string;
  avatarTextHex?: string;
}

export const BRANCH_THEMES: Record<GovCategory, BranchTheme> = {
  總統府: {
    accentHex: "#1e3a5f",
    softBgHex: "#eff6ff",
    textHex: "#1e3a5f",
    badgeClass: "bg-slate-900/10 text-slate-900 ring-slate-900/15",
    dotClass: "bg-[#1e3a5f]",
    ringClass: "ring-[#1e3a5f]",
    avatarBgClass: "from-[#1e3a5f] to-[#2c5282]",
  },
  行政院: {
    accentHex: "#0f766e",
    softBgHex: "#f0fdfa",
    textHex: "#115e59",
    badgeClass: "bg-teal-50 text-teal-800 ring-teal-600/20",
    dotClass: "bg-teal-700",
    ringClass: "ring-teal-700",
    avatarBgClass: "from-teal-700 to-emerald-700",
  },
  部會: {
    accentHex: "#0369a1",
    softBgHex: "#f0f9ff",
    textHex: "#075985",
    badgeClass: "bg-sky-50 text-sky-800 ring-sky-600/20",
    dotClass: "bg-sky-700",
    ringClass: "ring-sky-700",
    avatarBgClass: "from-sky-700 to-blue-700",
  },
  署局機關: {
    accentHex: "#4338ca",
    softBgHex: "#eef2ff",
    textHex: "#3730a3",
    badgeClass: "bg-indigo-50 text-indigo-800 ring-indigo-600/20",
    dotClass: "bg-indigo-700",
    ringClass: "ring-indigo-700",
    avatarBgClass: "from-indigo-700 to-blue-700",
  },
  立法院: {
    accentHex: "#b91c1c",
    softBgHex: "#fef2f2",
    textHex: "#991b1b",
    badgeClass: "bg-red-50 text-red-800 ring-red-600/20",
    dotClass: "bg-red-700",
    ringClass: "ring-red-700",
    avatarBgClass: "from-red-700 to-rose-700",
  },
  立法委員: {
    accentHex: "#be123c",
    softBgHex: "#fff1f2",
    textHex: "#9f1239",
    badgeClass: "bg-rose-50 text-rose-800 ring-rose-600/20",
    dotClass: "bg-rose-700",
    ringClass: "ring-rose-700",
    avatarBgClass: "from-rose-700 to-red-700",
  },
  司法院: {
    accentHex: "#6d28d9",
    softBgHex: "#f5f3ff",
    textHex: "#5b21b6",
    badgeClass: "bg-violet-50 text-violet-800 ring-violet-600/20",
    dotClass: "bg-violet-700",
    ringClass: "ring-violet-700",
    avatarBgClass: "from-violet-700 to-purple-700",
  },
  考試院: {
    accentHex: "#b45309",
    softBgHex: "#fffbeb",
    textHex: "#92400e",
    badgeClass: "bg-amber-50 text-amber-800 ring-amber-600/20",
    dotClass: "bg-amber-700",
    ringClass: "ring-amber-700",
    avatarBgClass: "from-amber-700 to-orange-700",
  },
  監察院: {
    accentHex: "#475569",
    softBgHex: "#f8fafc",
    textHex: "#334155",
    badgeClass: "bg-slate-100 text-slate-700 ring-slate-500/20",
    dotClass: "bg-slate-600",
    ringClass: "ring-slate-600",
    avatarBgClass: "from-slate-600 to-slate-700",
  },
  地方政府: {
    accentHex: "#1d4ed8",
    softBgHex: "#eff6ff",
    textHex: "#1e40af",
    badgeClass: "bg-blue-50 text-blue-800 ring-blue-600/20",
    dotClass: "bg-blue-700",
    ringClass: "ring-blue-700",
    avatarBgClass: "from-blue-700 to-indigo-700",
  },
  地方局處: {
    accentHex: "#0284c7",
    softBgHex: "#f0f9ff",
    textHex: "#075985",
    badgeClass: "bg-sky-50 text-sky-800 ring-sky-600/20",
    dotClass: "bg-sky-600",
    ringClass: "ring-sky-600",
    avatarBgClass: "from-sky-600 to-cyan-700",
  },
  地方議會: {
    accentHex: "#9f1239",
    softBgHex: "#fff1f2",
    textHex: "#881337",
    badgeClass: "bg-rose-50 text-rose-800 ring-rose-600/20",
    dotClass: "bg-rose-700",
    ringClass: "ring-rose-700",
    avatarBgClass: "from-rose-700 to-pink-700",
  },
  地方議員: {
    accentHex: "#be123c",
    softBgHex: "#fff1f2",
    textHex: "#9f1239",
    badgeClass: "bg-rose-50 text-rose-800 ring-rose-600/20",
    dotClass: "bg-rose-600",
    ringClass: "ring-rose-600",
    avatarBgClass: "from-rose-600 to-red-700",
  },
};

export function getBranchTheme(category: GovCategory): BranchTheme {
  return BRANCH_THEMES[category] ?? BRANCH_THEMES["部會"];
}

export function getPartyStyle(party: PartyAffiliation): PartyStyle {
  return resolvePartySpec(party);
}

/**
 * 依據節點身分回傳視覺主題：
 * - 立法院四個黨團分組節點 (`ly-caucus-*`) 與 22 縣市議會政黨分組節點 (`local-caucus-*`)
 *   一律自動套用全台灣政黨註冊表之對應政黨色系與高對比字色
 * - 其餘節點依機關分類套用憲政與地方機關色系
 */
export function getNodeVisualTheme(
  node: Pick<GovOfficialNode, "id" | "category" | "party">,
): BranchTheme {
  if (
    node.id.startsWith("ly-caucus-") ||
    node.id.startsWith("local-caucus-")
  ) {
    const party = resolvePartySpec(node.party);
    return {
      accentHex: party.accentHex,
      softBgHex: party.bgHex,
      textHex: party.textHex,
      badgeClass: party.badgeClass,
      dotClass: party.dotClass,
      ringClass: "ring-slate-400",
      avatarBgClass: "from-slate-700 to-slate-800",
      avatarBgHex: party.badgeBgHex,
      avatarTextHex: party.badgeTextHex,
    };
  }
  return getBranchTheme(node.category);
}

export function isEmblemAsset(photoUrl?: string): boolean {
  return Boolean(photoUrl && photoUrl.startsWith("/emblems/"));
}

export function getLeaderInitial(
  name: string,
  node?: Pick<GovOfficialNode, "id" | "party">,
): string {
  if (
    node &&
    (node.id.startsWith("ly-caucus-") || node.id.startsWith("local-caucus-"))
  ) {
    return resolvePartySpec(node.party).monogram;
  }
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.slice(0, 1) : "首";
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function getAncestors(
  node: GovOfficialNode,
  byId: Map<string, GovOfficialNode>,
): GovOfficialNode[] {
  const chain: GovOfficialNode[] = [];
  let current: GovOfficialNode | undefined = node;
  const visited = new Set<string>();

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    chain.unshift(current);
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }

  return chain;
}

export function getHostname(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}
