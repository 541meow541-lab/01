import centralSnapshotJson from "@/data/gov-org-snapshot.json";
import localSnapshotJson from "@/data/local-gov-snapshot.json";
import { normalizePartyName } from "@/data/party-registry";
import {
  TW_CENTRAL_GOV_DATA,
  type GovCategory,
  type GovOfficialNode,
  type GovTermRecord,
} from "@/data/tw-central-gov";
import { isEmblemAsset } from "./gov-theme";
import { getSupabaseClient } from "./supabase";

export type TermViewMode = "current" | "historical";

export interface GovDatasetBundle {
  nodes: GovOfficialNode[];
  syncedAt: string;
  sourceMode: "supabase" | "snapshot" | "static";
  historicalTermCount?: number;
  pendingTermCount?: number;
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
  person_id?: string | null;
  leader_name: string;
  party: string;
  photo_url: string | null;
  education: unknown;
  experience: unknown;
  note: string | null;
  term_label: string | null;
  status?: string | null;
  official_source_url: string | null;
  data_source: string | null;
  synced_at: string | null;
}

interface SupabaseTermRow {
  id: string;
  position_id: string;
  person_id: string;
  term_label: string | null;
  start_date: string | null;
  end_date: string | null;
  is_current: boolean;
  status: string | null;
  official_source_url: string | null;
  data_source: string | null;
  synced_at: string | null;
}

interface SupabasePersonRow {
  id: string;
  name: string;
  party: string | null;
  photo_url: string | null;
  education: unknown;
  experience: unknown;
  bio_note: string | null;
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

function buildDefaultCurrentTerm(node: GovOfficialNode): GovTermRecord {
  const status =
    node.termStatus ?? (node.title.includes("代理") ? "代理" : "現任");
  return {
    id: `term-${node.id}`,
    positionId: node.id,
    personId: `person-${node.id}`,
    leaderName: node.leaderName,
    party: node.party || "無黨籍",
    photoUrl: node.photoUrl ?? "",
    education: [...node.education],
    experience: [...node.experience],
    note: node.note,
    termLabel: node.termLabel,
    startDate: node.termStartDate,
    endDate: node.termEndDate,
    isCurrent: true,
    status,
    officialSourceUrl: node.officialSourceUrl,
    dataSource: node.dataSource,
  };
}

/**
 * 判斷一筆非現任 (`is_current = false`) 任期是否屬於「已卸任／歷史封存任期」
 * （排除 12/25 就職前預先寫入的 `term-pending-*` 當選待就職紀錄）。
 */
export function isHistoricalTermRecord(term: GovTermRecord): boolean {
  if (term.isCurrent) return false;
  if (
    term.id.startsWith("term-pending-") ||
    term.status.includes("待就職")
  ) {
    return false;
  }
  return true;
}

export function isPendingTermRecord(term: GovTermRecord): boolean {
  if (term.isCurrent) return false;
  return (
    term.id.startsWith("term-pending-") || term.status.includes("待就職")
  );
}

function sortTermRecords(records: GovTermRecord[]): GovTermRecord[] {
  return [...records].sort((a, b) => {
    // 排序優先序：當選待就職 -> 現任 -> 歷史封存（依結束日／起始日／ID 新到舊）
    const rank = (t: GovTermRecord): number => {
      if (isPendingTermRecord(t)) return 0;
      if (t.isCurrent) return 1;
      return 2;
    };
    const rDiff = rank(a) - rank(b);
    if (rDiff !== 0) return rDiff;

    const dateA = a.endDate ?? a.startDate ?? "";
    const dateB = b.endDate ?? b.startDate ?? "";
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return b.id.localeCompare(a.id);
  });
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
      const termStatus =
        node.termStatus ?? (node.title.includes("代理") ? "代理" : "現任");
      const withTerm: GovOfficialNode = {
        ...node,
        termStatus,
        isHistoricalView: false,
        termHistory:
          node.termHistory && node.termHistory.length > 0
            ? sortTermRecords(node.termHistory)
            : [buildDefaultCurrentTerm({ ...node, termStatus })],
      };
      mergedMap.set(node.id, withTerm);
    }

    return {
      nodes: Array.from(mergedMap.values()),
      syncedAt:
        localPayload.syncedAt ??
        centralPayload.syncedAt ??
        new Date().toISOString(),
      sourceMode: "snapshot",
      historicalTermCount: 0,
      pendingTermCount: 0,
    };
  }

  return {
    nodes: TW_CENTRAL_GOV_DATA.map((node) => ({
      ...node,
      termStatus: node.title.includes("代理") ? "代理" : "現任",
      isHistoricalView: false,
      termHistory: [buildDefaultCurrentTerm(node)],
    })),
    syncedAt: "",
    sourceMode: "static",
    historicalTermCount: 0,
    pendingTermCount: 0,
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

    // 一併讀取 terms 表中 is_current = false 的歷史封存任期 (term-hist-*) 與待就職任期 (term-pending-*)
    const nonCurrentTerms: SupabaseTermRow[] = [];
    for (let offset = 0; offset < 12000; offset += pageSize) {
      const { data: termData, error: termErr } = await supabase
        .from("terms")
        .select(
          "id,position_id,person_id,term_label,start_date,end_date,is_current,status,official_source_url,data_source,synced_at",
        )
        .eq("is_current", false)
        .order("id", { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (termErr || !termData) {
        break;
      }

      const termChunk = termData as SupabaseTermRow[];
      nonCurrentTerms.push(...termChunk);
      if (termChunk.length < pageSize) {
        break;
      }
    }

    const extraPeopleById = new Map<string, SupabasePersonRow>();
    const currentTermDatesByPosId = new Map<
      string,
      { id: string; startDate?: string; endDate?: string }
    >();

    if (nonCurrentTerms.length > 0) {
      const personIds = Array.from(
        new Set(nonCurrentTerms.map((t) => t.person_id).filter(Boolean)),
      );
      const batchSize = 200;
      for (let i = 0; i < personIds.length; i += batchSize) {
        const slice = personIds.slice(i, i + batchSize);
        const { data: peopleData } = await supabase
          .from("people")
          .select("id,name,party,photo_url,education,experience,bio_note")
          .in("id", slice);
        if (peopleData) {
          for (const p of peopleData as SupabasePersonRow[]) {
            extraPeopleById.set(p.id, p);
          }
        }
      }

      // 針對有歷史／待就職紀錄的職位，一併補齊其現任 term 的 start_date / end_date
      const posIds = Array.from(
        new Set(nonCurrentTerms.map((t) => t.position_id).filter(Boolean)),
      );
      for (let i = 0; i < posIds.length; i += batchSize) {
        const slice = posIds.slice(i, i + batchSize);
        const { data: currTermData } = await supabase
          .from("terms")
          .select("id,position_id,start_date,end_date")
          .eq("is_current", true)
          .in("position_id", slice);
        if (currTermData) {
          for (const ct of currTermData as Array<{
            id: string;
            position_id: string;
            start_date: string | null;
            end_date: string | null;
          }>) {
            currentTermDatesByPosId.set(ct.position_id, {
              id: ct.id,
              startDate: ct.start_date ?? undefined,
              endDate: ct.end_date ?? undefined,
            });
          }
        }
      }
    }

    const nonCurrentByPosId = new Map<string, GovTermRecord[]>();
    let historicalTermCount = 0;
    let pendingTermCount = 0;

    for (const t of nonCurrentTerms) {
      const person = extraPeopleById.get(t.person_id);
      if (!person) continue;

      const record: GovTermRecord = {
        id: t.id,
        positionId: t.position_id,
        personId: t.person_id,
        leaderName: person.name,
        party: person.party || "無黨籍",
        photoUrl: person.photo_url ?? "",
        education: toStringArray(person.education),
        experience: toStringArray(person.experience),
        note: person.bio_note ?? undefined,
        termLabel: t.term_label ?? undefined,
        startDate: t.start_date ?? undefined,
        endDate: t.end_date ?? undefined,
        isCurrent: false,
        status:
          t.status ??
          (t.id.startsWith("term-pending-") ? "當選待就職" : "卸任"),
        officialSourceUrl: t.official_source_url ?? "",
        dataSource: t.data_source ?? "supabase",
        syncedAt: t.synced_at ?? undefined,
      };

      if (isHistoricalTermRecord(record)) {
        historicalTermCount += 1;
      } else if (isPendingTermRecord(record)) {
        pendingTermCount += 1;
      }

      const list = nonCurrentByPosId.get(t.position_id) ?? [];
      list.push(record);
      nonCurrentByPosId.set(t.position_id, list);
    }

    const nodes: GovOfficialNode[] = allRows.map((row) => {
      const currDates = currentTermDatesByPosId.get(row.id);
      const termStatus =
        row.status ?? (row.title.includes("代理") ? "代理" : "現任");
      const baseNode: GovOfficialNode = {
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
        termStatus,
        termStartDate: currDates?.startDate,
        termEndDate: currDates?.endDate,
        isHistoricalView: false,
        officialSourceUrl: row.official_source_url ?? "",
        dataSource: row.data_source ?? "supabase",
      };

      const currentTermRecord: GovTermRecord = {
        ...buildDefaultCurrentTerm(baseNode),
        id: currDates?.id ?? `term-${row.id}`,
        personId: row.person_id ?? `person-${row.id}`,
        syncedAt: row.synced_at ?? undefined,
      };

      const extraRecords = nonCurrentByPosId.get(row.id) ?? [];
      baseNode.termHistory = sortTermRecords([
        currentTermRecord,
        ...extraRecords,
      ]);

      return baseNode;
    });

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
      historicalTermCount,
      pendingTermCount,
    };
  } catch {
    return null;
  }
}

export interface TermModeDatasetResult {
  nodes: GovOfficialNode[];
  historicalPositionCount: number;
  pendingPositionCount: number;
  appliedHistoricalCount: number;
}

/**
 * 依「現任／現屆」或「歷史封存任期（2022–2026／歷屆）」切換各職位顯示人員。
 * - 若切至歷史模式且該職位已有 `is_current = false` 的卸任封存紀錄，卡片切換為該卸任人員並標記 `isHistoricalView = true`。
 * - 若該職位尚無歷史封存紀錄（例如 12/25 交接前尚未產生卸任封存），則平順保留現任人員與完整樹狀結構，絕不產生空節點。
 */
export function applyTermModeToNodes(
  baseNodes: GovOfficialNode[],
  mode: TermViewMode,
): TermModeDatasetResult {
  let historicalPositionCount = 0;
  let pendingPositionCount = 0;
  let appliedHistoricalCount = 0;

  const nodes = baseNodes.map((node) => {
    const history = node.termHistory ?? [];
    const archivedTerms = history.filter(isHistoricalTermRecord);
    const pendingTerms = history.filter(isPendingTermRecord);

    if (archivedTerms.length > 0) {
      historicalPositionCount += 1;
    }
    if (pendingTerms.length > 0) {
      pendingPositionCount += 1;
    }

    if (mode !== "historical" || archivedTerms.length === 0) {
      if (!node.isHistoricalView) {
        return node;
      }
      return {
        ...node,
        isHistoricalView: false,
      };
    }

    const hist = archivedTerms[0];
    appliedHistoricalCount += 1;
    const fallbackEmblem = isEmblemAsset(node.photoUrl) ? node.photoUrl : "";

    return {
      ...node,
      leaderName: hist.leaderName,
      party: hist.party || "無黨籍",
      photoUrl: hist.photoUrl || fallbackEmblem,
      education: [...hist.education],
      experience: [...hist.experience],
      note: hist.note,
      termLabel: hist.termLabel ?? node.termLabel,
      termStatus: hist.status || "卸任",
      termStartDate: hist.startDate,
      termEndDate: hist.endDate,
      officialSourceUrl: hist.officialSourceUrl || node.officialSourceUrl,
      dataSource: hist.dataSource ?? node.dataSource,
      isHistoricalView: true,
    };
  });

  return {
    nodes,
    historicalPositionCount,
    pendingPositionCount,
    appliedHistoricalCount,
  };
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
