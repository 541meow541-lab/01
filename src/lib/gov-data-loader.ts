import centralSnapshotJson from "@/data/gov-org-snapshot.json";
import localSnapshotJson from "@/data/local-gov-snapshot.json";
import { normalizePartyName } from "@/data/party-registry";
import {
  TW_CENTRAL_GOV_DATA,
  type GovCategory,
  type GovOfficialNode,
} from "@/data/tw-central-gov";
import { getSupabaseClient } from "./supabase";

export interface GovDatasetBundle {
  nodes: GovOfficialNode[];
  syncedAt: string;
  sourceMode: "supabase" | "snapshot" | "static";
}

interface SnapshotPayload {
  syncedAt?: string;
  nodes?: GovOfficialNode[];
}

interface SupabaseViewRow {
  id: string;
  parent_id: string | null;
  agency_code: string | null;
  agency_name: string;
  short_name: string | null;
  category: string;
  level: number;
  rank_tier: string | null;
  title: string;
  constituency: string | null;
  committee: string | null;
  leader_name: string;
  party: string;
  photo_url: string | null;
  education: unknown;
  experience: unknown;
  note: string | null;
  term_label: string | null;
  official_source_url: string | null;
  data_source: string | null;
  synced_at: string | null;
}

const ALLOWED_CATEGORIES: GovCategory[] = [
  "總統府",
  "行政院",
  "立法院",
  "司法院",
  "考試院",
  "監察院",
  "部會",
  "署局機關",
  "立法委員",
  "地方政府",
  "地方局處",
  "地方議會",
  "地方議員",
];

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function toGovCategory(raw: string): GovCategory {
  return (
    ALLOWED_CATEGORIES.includes(raw as GovCategory) ? raw : "部會"
  ) as GovCategory;
}

export function getInitialGovDataset(): GovDatasetBundle {
  const centralPayload = centralSnapshotJson as SnapshotPayload;
  const localPayload = localSnapshotJson as SnapshotPayload;

  const centralNodes = Array.isArray(centralPayload.nodes)
    ? centralPayload.nodes
    : [];
  const localNodes = Array.isArray(localPayload.nodes)
    ? localPayload.nodes
    : [];

  if (centralNodes.length > 0 || localNodes.length > 0) {
    const mergedMap = new Map<string, GovOfficialNode>();
    for (const node of [...centralNodes, ...localNodes]) {
      mergedMap.set(node.id, node);
    }

    return {
      nodes: Array.from(mergedMap.values()),
      syncedAt:
        localPayload.syncedAt ??
        centralPayload.syncedAt ??
        new Date().toISOString(),
      sourceMode: "snapshot",
    };
  }

  return {
    nodes: TW_CENTRAL_GOV_DATA,
    syncedAt: "",
    sourceMode: "static",
  };
}

/**
 * 從 Supabase `gov_org_chart_nodes` 視圖分頁載入全國完整即時資料（突破 PostgREST 單次 1,000 筆上限）。
 * 若尚未建立資料表或尚無紀錄則回傳 null，前端自動沿用官方開放資料快照。
 */
export async function fetchGovDatasetFromSupabase(): Promise<GovDatasetBundle | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  try {
    const pageSize = 1000;
    const allRows: SupabaseViewRow[] = [];

    for (let offset = 0; offset < 12000; offset += pageSize) {
      const { data, error } = await supabase
        .from("gov_org_chart_nodes")
        .select("*")
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error || !data) {
        return null;
      }

      const chunk = data as SupabaseViewRow[];
      allRows.push(...chunk);

      if (chunk.length < pageSize) {
        break;
      }
    }

    if (allRows.length === 0) {
      return null;
    }

    const nodes: GovOfficialNode[] = allRows.map((row) => ({
      id: row.id,
      parentId: row.parent_id ?? "",
      agencyCode: row.agency_code ?? undefined,
      agencyName: row.agency_name,
      shortName: row.short_name ?? row.agency_name,
      category: toGovCategory(row.category),
      level: typeof row.level === "number" ? row.level : 0,
      rankTier: row.rank_tier ?? undefined,
      title: row.title,
      constituency: row.constituency ?? undefined,
      committee: row.committee ?? undefined,
      leaderName: row.leader_name,
      party: row.party || "無黨籍",
      photoUrl: row.photo_url ?? "",
      education: toStringArray(row.education),
      experience: toStringArray(row.experience),
      note: row.note ?? undefined,
      termLabel: row.term_label ?? undefined,
      officialSourceUrl: row.official_source_url ?? "",
      dataSource: row.data_source ?? "supabase",
    }));

    // 確認樹狀完整性（確保存在根節點且無孤兒節點）
    const idSet = new Set(nodes.map((n) => n.id));
    const hasRoot = nodes.some((n) => n.parentId === "");
    const validNodes = nodes.filter(
      (n) => n.parentId === "" || idSet.has(n.parentId),
    );
    if (!hasRoot || validNodes.length === 0) {
      return null;
    }

    return {
      nodes: validNodes,
      syncedAt: allRows[0]?.synced_at ?? new Date().toISOString(),
      sourceMode: "supabase",
    };
  } catch {
    return null;
  }
}

export type ViewScope = "all" | "central" | "local";
export type LevelFilterValue = "all" | "0-1" | "2" | "3" | "4+";
export type BranchFilterValue =
  | "all"
  | "president"
  | "executive-yuan"
  | "legislative-yuan"
  | "judicial-yuan"
  | "examination-yuan"
  | "control-yuan"
  | "local-gov-hub"
  | "local-exec"
  | "local-council";

export interface FilteredTreeResult {
  nodes: Array<GovOfficialNode & { _isFilterBridge?: boolean }>;
  matchedCount: number;
  hasActiveFilter: boolean;
}

/**
 * 依「中央政府／地方 22 縣市／全國完整架構」層級檢視模式裁切組織樹。
 * 切換至「地方 22 縣市」時，自動以 `local-gov-hub` 為根節點並重算層級深度。
 */
export function extractScopedNodes(
  allNodes: GovOfficialNode[],
  scope: ViewScope,
): GovOfficialNode[] {
  if (scope === "all") {
    return allNodes;
  }

  if (scope === "central") {
    return allNodes.filter((n) => !n.id.startsWith("local-"));
  }

  // scope === "local"
  const localNodes = allNodes.filter((n) => n.id.startsWith("local-"));
  if (localNodes.length === 0) {
    return allNodes;
  }

  return localNodes.map((n) => {
    if (n.id === "local-gov-hub") {
      return {
        ...n,
        parentId: "",
        level: 0,
      };
    }
    return {
      ...n,
      level: Math.max(1, n.level - 1),
    };
  });
}

/**
 * 依層級、機關分支、政黨篩選節點，同時保留命中節點的所有祖先路徑，
 * 確保 D3 組織樹保持完整連通不出現孤兒節點。
 */
export function filterGovOrgTree(
  allNodes: GovOfficialNode[],
  byId: Map<string, GovOfficialNode>,
  filters: {
    level: LevelFilterValue;
    branch: BranchFilterValue;
    party: string;
  },
): FilteredTreeResult {
  const hasActiveFilter =
    filters.level !== "all" ||
    filters.branch !== "all" ||
    filters.party !== "all";

  if (!hasActiveFilter) {
    return {
      nodes: allNodes.map((n) => ({
        ...n,
        education: [...n.education],
        experience: [...n.experience],
        _isFilterBridge: false,
      })),
      matchedCount: allNodes.length,
      hasActiveFilter: false,
    };
  }

  // 預先計算每個節點所屬的頂層分支（五院／總統府／地方政府／地方議會）
  const topBranchCache = new Map<string, BranchFilterValue>();
  const resolveTopBranch = (node: GovOfficialNode): BranchFilterValue => {
    const cached = topBranchCache.get(node.id);
    if (cached) return cached;

    let current: GovOfficialNode | undefined = node;
    const visited = new Set<string>();
    let result: BranchFilterValue = "president";

    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      if (
        current.id === "executive-yuan" ||
        current.id === "legislative-yuan" ||
        current.id === "judicial-yuan" ||
        current.id === "examination-yuan" ||
        current.id === "control-yuan" ||
        current.id === "local-gov-hub"
      ) {
        result = current.id;
        break;
      }
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }

    topBranchCache.set(node.id, result);
    return result;
  };

  const normalizedFilterParty =
    filters.party !== "all" ? normalizePartyName(filters.party) : "all";
  const matchedIds = new Set<string>();

  for (const node of allNodes) {
    // 1. 層級條件
    if (filters.level === "0-1" && node.level > 1) continue;
    if (filters.level === "2" && node.level !== 2) continue;
    if (filters.level === "3" && node.level !== 3) continue;
    if (filters.level === "4+" && node.level < 4) continue;

    // 2. 機關分支條件
    if (filters.branch !== "all") {
      if (filters.branch === "local-exec") {
        if (
          node.category !== "地方政府" &&
          node.category !== "地方局處"
        ) {
          continue;
        }
      } else if (filters.branch === "local-council") {
        if (
          node.category !== "地方議會" &&
          node.category !== "地方議員"
        ) {
          continue;
        }
      } else {
        const nodeBranch = resolveTopBranch(node);
        if (nodeBranch !== filters.branch) continue;
      }
    }

    // 3. 政黨條件
    if (
      normalizedFilterParty !== "all" &&
      normalizePartyName(node.party) !== normalizedFilterParty
    ) {
      continue;
    }

    matchedIds.add(node.id);
  }

  // 補齊所有命中節點的祖先鏈，確保連通到根節點
  const keptIds = new Set<string>(matchedIds);
  for (const id of matchedIds) {
    let curr = byId.get(id);
    const visited = new Set<string>();
    while (curr?.parentId && !visited.has(curr.parentId)) {
      visited.add(curr.parentId);
      keptIds.add(curr.parentId);
      curr = byId.get(curr.parentId);
    }
  }

  // 若無任何命中，仍保留根節點避免空圖報錯
  if (keptIds.size === 0 && allNodes.length > 0) {
    const root = allNodes.find((n) => n.parentId === "") ?? allNodes[0];
    return {
      nodes: [
        {
          ...root,
          education: [...root.education],
          experience: [...root.experience],
          _isFilterBridge: true,
        },
      ],
      matchedCount: 0,
      hasActiveFilter: true,
    };
  }

  const filteredNodes = allNodes
    .filter((n) => keptIds.has(n.id))
    .map((n) => ({
      ...n,
      education: [...n.education],
      experience: [...n.experience],
      _isFilterBridge: !matchedIds.has(n.id),
    }));

  return {
    nodes: filteredNodes,
    matchedCount: matchedIds.size,
    hasActiveFilter: true,
  };
}
