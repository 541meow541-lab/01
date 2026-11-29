"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";
import type { OrgChart, OrgChartLayout } from "d3-org-chart";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Database,
  Filter,
  Globe,
  History,
  Landmark,
  Layers,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  TW_22_CITY_OPTIONS,
  TW_CITY_REGIONS,
  type TaiwanCityOption,
} from "@/data/tw-22-cities";
import {
  DATA_UPDATED_AT,
  type GovCategory,
  type GovOfficialNode,
} from "@/data/tw-central-gov";
import {
  applyTermModeToNodes,
  extractScopedNodes,
  fetchGovDatasetFromSupabase,
  filterGovOrgTree,
  type BranchFilterValue,
  type LevelFilterValue,
  type TermViewMode,
  type ViewScope,
} from "@/lib/gov-data-loader";
import {
  escapeHtml,
  getBranchTheme,
  getLeaderInitial,
  getNodeVisualTheme,
  getPartyStyle,
  isEmblemAsset,
  normalizePartyName,
} from "@/lib/gov-theme";
import { OfficialSidebar } from "./OfficialSidebar";
import { TaiwanCountyMap } from "./TaiwanCountyMap";

interface GovOrgChartExplorerProps {
  initialData: GovOfficialNode[];
  initialSourceMode: "supabase" | "snapshot" | "static";
  initialSyncedAt?: string;
}

const QUICK_JUMP_TARGETS: Array<{
  id: string;
  label: string;
  category: GovCategory;
}> = [
  { id: "president", label: "總統府", category: "總統府" },
  { id: "executive-yuan", label: "行政院", category: "行政院" },
  { id: "legislative-yuan", label: "立法院", category: "立法院" },
  { id: "judicial-yuan", label: "司法院", category: "司法院" },
  { id: "examination-yuan", label: "考試院", category: "考試院" },
  { id: "control-yuan", label: "監察院", category: "監察院" },
];

const CENTRAL_BRANCH_OPTIONS: Array<{ value: BranchFilterValue; label: string }> = [
  { value: "all", label: "全部中央機關" },
  { value: "president", label: "總統府與國安會" },
  { value: "executive-yuan", label: "行政院暨部會署局" },
  { value: "legislative-yuan", label: "立法院暨 113 席立委" },
  { value: "judicial-yuan", label: "司法院與大法官" },
  { value: "examination-yuan", label: "考試院" },
  { value: "control-yuan", label: "監察院" },
];

const LOCAL_BRANCH_OPTIONS: Array<{ value: BranchFilterValue; label: string }> = [
  { value: "all", label: "政府與議會（雙軌）" },
  { value: "local-exec", label: "22 縣市政府與局處" },
  { value: "local-council", label: "22 縣市議會與議員" },
];

const ALL_BRANCH_OPTIONS: Array<{ value: BranchFilterValue; label: string }> = [
  { value: "all", label: "全國所有機關" },
  { value: "president", label: "總統府與國安會" },
  { value: "executive-yuan", label: "行政院暨部會署局" },
  { value: "legislative-yuan", label: "立法院暨 113 席立委" },
  { value: "judicial-yuan", label: "司法院與大法官" },
  { value: "examination-yuan", label: "考試院" },
  { value: "control-yuan", label: "監察院" },
  { value: "local-gov-hub", label: "地方 22 縣市（全部）" },
  { value: "local-exec", label: "22 縣市政府與局處" },
  { value: "local-council", label: "22 縣市議會與議員" },
];

function getLevelOptionsForScope(
  scope: ViewScope,
): Array<{ value: LevelFilterValue; label: string }> {
  if (scope === "central") {
    return [
      { value: "all", label: "全部層級" },
      { value: "0-1", label: "第 1–2 層（總統府與五院）" },
      { value: "2", label: "第 3 層（部會與黨團）" },
      { value: "3", label: "第 4 層（署局與 113 席立委）" },
    ];
  }
  if (scope === "local") {
    return [
      { value: "all", label: "全部層級" },
      { value: "0-1", label: "第 1–2 層（全臺 22 縣市）" },
      { value: "2", label: "第 3 層（縣市政府與議會）" },
      { value: "3", label: "第 4 層（局處／副首長／政黨分組）" },
      { value: "4+", label: "第 5 層（局處正副首長與全體議員）" },
    ];
  }
  return [
    { value: "all", label: "全部層級" },
    { value: "0-1", label: "第 1–2 層（總統府／五院／地方總覽）" },
    { value: "2", label: "第 3 層（部會／立院黨團／22 縣市）" },
    { value: "3", label: "第 4 層（署局／立委／縣市政府與議會）" },
    { value: "4+", label: "第 5–6 層（地方局處／黨團與議員）" },
  ];
}

function getDefaultExpandDepth(scope: ViewScope): number {
  if (scope === "central") return 2; // 總統府 -> 五院 -> 部會/黨團
  if (scope === "local") return 1; // 地方總覽 -> 22 縣市（點擊縣市展開雙軌政府與議會）
  return 1; // 全國視圖預設展開前 2 層（總統府 -> 五院 + 地方 22 縣市），保持 1,800+ 筆資料極致流暢
}

export function GovOrgChartExplorer({
  initialData,
  initialSourceMode,
}: GovOrgChartExplorerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartWrapperRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<OrgChart<GovOfficialNode> | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusIdRef = useRef<string | null>(null);
  const pendingExpandChildrenRef = useRef<boolean>(false);

  // 支援從 Supabase 分頁即時同步（若尚無連線則平滑沿用官方開放資料快照）
  const [data, setData] = useState<GovOfficialNode[]>(initialData);
  const [sourceMode, setSourceMode] = useState<
    "supabase" | "snapshot" | "static"
  >(initialSourceMode);

  // 中央／地方／全國層級快速切換 + 現任／歷史封存任期切換 + 台灣 22 縣市互動地圖開關
  const [viewScope, setViewScope] = useState<ViewScope>("all");
  const [termViewMode, setTermViewMode] = useState<TermViewMode>("current");
  const [selectedCitySlug, setSelectedCitySlug] = useState<string>("");
  const [isMapOpen, setIsMapOpen] = useState<boolean>(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeResultIndex, setActiveResultIndex] = useState(0);

  // 多維度篩選：層級 / 機關 / 政黨
  const [levelFilter, setLevelFilter] = useState<LevelFilterValue>("all");
  const [branchFilter, setBranchFilter] = useState<BranchFilterValue>("all");
  const [partyFilter, setPartyFilter] = useState<string>("all");

  const [layoutMode, setLayoutMode] = useState<OrgChartLayout>("top");
  const [isCompact, setIsCompact] = useState(true);
  const [isChartReady, setIsChartReady] = useState(false);

  // 啟動時分頁向 Supabase 讀取全國完整最新資料（突破 1,000 筆單頁限制）
  useEffect(() => {
    let active = true;
    fetchGovDatasetFromSupabase().then((bundle) => {
      if (!active || !bundle) return;
      setData(bundle.nodes);
      setSourceMode("supabase");
    });
    return () => {
      active = false;
    };
  }, []);

  // 搜尋輸入防抖（大型 1,800+ 節點資料集效能優化）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // 依目前「現任／現屆」或「歷史封存任期」模式解析各職位顯示資料（無歷史封存之職位平順保留現任資料）
  const termResolved = useMemo(
    () => applyTermModeToNodes(data, termViewMode),
    [data, termViewMode],
  );
  const activeData = termResolved.nodes;

  // 全國節點統計（用於層級切換器計數）
  const scopeCounts = useMemo(() => {
    let central = 0;
    let local = 0;
    for (const item of activeData) {
      if (item.id.startsWith("local-")) {
        local += 1;
      } else {
        central += 1;
      }
    }
    return { all: activeData.length, central, local };
  }, [activeData]);

  // 依目前層級視圖裁切節點（切換至地方視圖時自動以 local-gov-hub 為根）
  const scopedNodes = useMemo(
    () => extractScopedNodes(activeData, viewScope),
    [activeData, viewScope],
  );

  const allNodesById = useMemo(() => {
    const map = new Map<string, GovOfficialNode>();
    for (const item of activeData) {
      map.set(item.id, item);
    }
    return map;
  }, [activeData]);

  const scopedNodesById = useMemo(() => {
    const map = new Map<string, GovOfficialNode>();
    for (const item of scopedNodes) {
      map.set(item.id, item);
    }
    return map;
  }, [scopedNodes]);

  // 動態計算目前視圖中的政黨選項與席次統計（依正規化黨名聚合）
  const partyOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of scopedNodes) {
      const p = normalizePartyName(item.party);
      counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    const preferredOrder = [
      "民主進步黨",
      "中國國民黨",
      "台灣民眾黨",
      "時代力量",
      "台灣基進",
      "親民黨",
      "新黨",
      "社會民主黨",
      "台灣綠黨",
      "台灣團結聯盟",
      "勞動黨",
      "無黨團結聯盟",
      "小民參政歐巴桑聯盟",
      "無黨籍",
    ];
    const extras = Array.from(counts.keys())
      .filter((p) => !preferredOrder.includes(p))
      .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));

    return [...preferredOrder, ...extras]
      .filter((p) => counts.has(p))
      .map((party) => ({ party, count: counts.get(party) ?? 0 }));
  }, [scopedNodes]);

  // 依層級 / 機關 / 政黨計算樹狀篩選結果（保留完整祖先路徑）
  const filteredTree = useMemo(
    () =>
      filterGovOrgTree(scopedNodes, scopedNodesById, {
        level: levelFilter,
        branch: branchFilter,
        party: partyFilter,
      }),
    [scopedNodes, scopedNodesById, levelFilter, branchFilter, partyFilter],
  );

  const selectedOfficial = useMemo(
    () => (selectedId ? (allNodesById.get(selectedId) ?? null) : null),
    [selectedId, allNodesById],
  );

  // 全國模糊搜尋（跨中央與 22 縣市搜尋機關、首長、立委、議員、選區、政黨、學經歷與歷任姓名）
  const searchResults = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return [];

    const exactMatches: GovOfficialNode[] = [];
    const partialMatches: GovOfficialNode[] = [];

    for (const item of activeData) {
      const nameLower = item.leaderName.toLowerCase();
      const agencyLower = item.agencyName.toLowerCase();
      if (nameLower === q || agencyLower === q || item.shortName?.toLowerCase() === q) {
        exactMatches.push(item);
        continue;
      }

      const historyNames = (item.termHistory ?? [])
        .map((t) => `${t.leaderName} ${t.termLabel ?? ""}`)
        .join(" ");

      const haystack = [
        item.agencyName,
        item.shortName ?? "",
        item.leaderName,
        item.title,
        item.party,
        item.category,
        item.constituency ?? "",
        item.committee ?? "",
        historyNames,
        ...item.education,
        ...item.experience,
      ]
        .join(" ")
        .toLowerCase();
      if (haystack.includes(q)) {
        partialMatches.push(item);
      }
      if (exactMatches.length + partialMatches.length >= 24) break;
    }

    return [...exactMatches, ...partialMatches].slice(0, 14);
  }, [activeData, debouncedQuery]);

  // 定位節點：自動展開祖先鏈（可選展開第一層子節點）、高亮至根路徑、置中並開啟右側詳細欄
  const focusNode = useCallback(
    (nodeId: string, expandFirstLevelChildren = false) => {
      setSelectedId(nodeId);
      const chart = chartRef.current;
      if (!chart) return;

      chart.clearHighlighting().setExpanded(nodeId, true);
      if (expandFirstLevelChildren) {
        const firstChild = filteredTree.nodes.find(
          (n) => n.parentId === nodeId,
        );
        if (firstChild) {
          chart.setExpanded(firstChild.id, true);
        }
      }
      chart
        .setUpToTheRootHighlighted(nodeId)
        .setCentered(nodeId)
        .render();
    },
    [filteredTree.nodes],
  );

  const handleCloseSidebar = useCallback(() => {
    setSelectedId(null);
    const chart = chartRef.current;
    if (chart) {
      chart.clearHighlighting().render();
    }
  }, []);

  const handleResetFilters = useCallback(() => {
    setLevelFilter("all");
    setBranchFilter("all");
    setPartyFilter("all");
  }, []);

  const handleSwitchScope = useCallback((nextScope: ViewScope) => {
    setViewScope(nextScope);
    setLevelFilter("all");
    setBranchFilter("all");
    setPartyFilter("all");
    setSelectedCitySlug("");
    setSelectedId(null);
  }, []);

  // 台灣地圖／縣市選單點擊連動：展開縣市政府祖先路徑與第一層子節點（局處、議會、鄉鎮市區分組）、置中畫布並開啟首長側邊面板
  const handleSelectCountyFromMap = useCallback(
    (
      cityOption: TaiwanCityOption,
      targetKind: "gov" | "council" | "districts" = "gov",
    ) => {
      setSelectedCitySlug(cityOption.slug);
      const targetNodeId =
        targetKind === "council"
          ? cityOption.councilNodeId
          : targetKind === "districts"
            ? `local-districts-${cityOption.slug}`
            : cityOption.govNodeId;

      if (typeof window !== "undefined" && window.innerWidth < 768) {
        setIsMapOpen(false);
      }

      const needsScopeSwitch = viewScope === "central";
      const hasFilters =
        levelFilter !== "all" || branchFilter !== "all" || partyFilter !== "all";

      if (needsScopeSwitch || hasFilters) {
        pendingFocusIdRef.current = targetNodeId;
        pendingExpandChildrenRef.current = true;
        if (needsScopeSwitch) setViewScope("local");
        if (hasFilters) {
          setLevelFilter("all");
          setBranchFilter("all");
          setPartyFilter("all");
        }
      } else {
        focusNode(targetNodeId, true);
      }
    },
    [viewScope, levelFilter, branchFilter, partyFilter, focusNode],
  );

  // 22 縣市直達跳轉：與互動地圖共用展開／置中／開啟首長詳情邏輯
  const handleJumpToCity = useCallback(
    (slug: string) => {
      setSelectedCitySlug(slug);
      if (!slug) return;

      const cityOption = TW_22_CITY_OPTIONS.find((c) => c.slug === slug);
      if (!cityOption) return;

      handleSelectCountyFromMap(cityOption, "gov");
    },
    [handleSelectCountyFromMap],
  );

  // 初始化 d3-org-chart 執行個體（只建立一次，資料與篩選變更時採高效局部更新）
  useEffect(() => {
    let isCancelled = false;
    const containerEl = containerRef.current;
    const wrapperEl = chartWrapperRef.current;
    if (!containerEl || !wrapperEl) return;

    let resizeObserver: ResizeObserver | null = null;

    async function initChart() {
      const { OrgChart: D3OrgChart } = await import("d3-org-chart");
      const currentContainer = containerRef.current;
      const currentWrapper = chartWrapperRef.current;
      if (isCancelled || !currentContainer || !currentWrapper) {
        return;
      }

      const rect = currentWrapper.getBoundingClientRect();
      const chart = new D3OrgChart<GovOfficialNode>();

      chart
        .container(currentContainer)
        .svgWidth(Math.max(320, Math.floor(rect.width)))
        .svgHeight(Math.max(420, Math.floor(rect.height)))
        .layout("top")
        .compact(true)
        .rootMargin(44)
        .nodeWidth(() => 256)
        .nodeHeight(() => 118)
        .childrenMargin(() => 54)
        .compactMarginBetween(() => 24)
        .compactMarginPair(() => 52)
        .neighbourMargin(() => 34)
        .siblingsMargin(() => 22)
        .scaleExtent([0.1, 2.2])
        .duration(280)
        .setActiveNodeCentered(true)
        .nodeContent((d) => {
          const item = d.data;
          const theme = getNodeVisualTheme(item);
          const party = getPartyStyle(item.party);
          const initial = escapeHtml(getLeaderInitial(item.leaderName, item));
          const avatarBg = theme.avatarBgHex ?? theme.accentHex;
          const avatarText = theme.avatarTextHex ?? "#ffffff";

          const agency = escapeHtml(
            item.constituency && item.category === "立法委員"
              ? `${item.constituency}${item.committee ? `・${item.committee}` : ""}`
              : item.agencyName,
          );
          const leader = escapeHtml(item.leaderName);
          const title = escapeHtml(item.title);
          const partyLabel = escapeHtml(item.party);
          const isHighlighted = Boolean(item._highlighted);
          const isPathHighlighted = Boolean(item._upToTheRootHighlighted);
          const isBridge = Boolean(item._isFilterBridge);
          const isHistorical = Boolean(item.isHistoricalView);
          const isEmblem = isEmblemAsset(item.photoUrl);

          const borderColor = isHighlighted
            ? theme.accentHex
            : isPathHighlighted
              ? theme.accentHex
              : isHistorical
                ? "#f59e0b"
                : "#e2e8f0";
          const boxShadow = isHighlighted
            ? `0 0 0 3px ${theme.accentHex}33, 0 12px 24px -8px rgba(15, 23, 42, 0.18)`
            : "0 4px 12px -4px rgba(15, 23, 42, 0.08), 0 1px 2px rgba(15, 23, 42, 0.04)";
          const cardOpacity = isBridge ? "0.72" : "1";
          const historicalBadgeHtml = isHistorical
            ? `<span style="display:inline-flex;align-items:center;padding:1.5px 6px;border-radius:999px;font-size:10px;font-weight:700;background:#fef3c7;color:#92400e;border:1px solid #fcd34d;white-space:nowrap;flex-shrink:0;">歷史任期／已卸任</span>`
            : "";

          // 正式公開官方徽章（白底留白完整呈現）或本地快取真實大頭照（載入失敗自動降級為高對比核心字徽章）
          const avatarHtml = item.photoUrl
            ? isEmblem
              ? `
                <div style="position:relative;width:48px;height:48px;border-radius:12px;overflow:hidden;flex-shrink:0;background:#ffffff;border:1.5px solid #e2e8f0;padding:4px;box-sizing:border-box;box-shadow:0 1px 3px rgba(15,23,42,0.08);">
                  <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:${avatarBg};color:${avatarText};font-weight:700;font-size:18px;">${initial}</div>
                  <img
                    src="${escapeHtml(item.photoUrl)}"
                    alt="${agency}"
                    loading="lazy"
                    decoding="async"
                    onerror="this.style.display='none'"
                    style="position:relative;z-index:1;width:100%;height:100%;object-fit:contain;background:#ffffff;display:block;"
                  />
                </div>
              `
              : `
                <div style="position:relative;width:48px;height:48px;border-radius:12px;overflow:hidden;flex-shrink:0;background:${avatarBg};border:1.5px solid #e2e8f0;">
                  <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:${avatarText};font-weight:700;font-size:18px;">${initial}</div>
                  <img
                    src="${escapeHtml(item.photoUrl)}"
                    alt="${leader}"
                    loading="lazy"
                    decoding="async"
                    referrerpolicy="no-referrer"
                    onerror="this.style.display='none'"
                    style="position:relative;z-index:1;width:100%;height:100%;object-fit:cover;object-position:top center;display:block;"
                  />
                </div>
              `
            : `<div style="width:46px;height:46px;border-radius:12px;background:${avatarBg};color:${avatarText};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:18px;flex-shrink:0;box-shadow:inset 0 1px 0 rgba(255,255,255,0.22);">${initial}</div>`;

          return `
            <div style="width:${d.width}px;height:${d.height}px;box-sizing:border-box;padding:2px;opacity:${cardOpacity};">
              <div style="
                width:100%;
                height:100%;
                box-sizing:border-box;
                background:#ffffff;
                border:1.5px solid ${borderColor};
                border-radius:14px;
                overflow:hidden;
                box-shadow:${boxShadow};
                display:flex;
                flex-direction:column;
                cursor:pointer;
                font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',system-ui,sans-serif;
              ">
                <div style="height:4px;width:100%;background:${theme.accentHex};flex-shrink:0;"></div>
                <div style="flex:1;display:flex;align-items:center;gap:11px;padding:11px 13px;">
                  ${avatarHtml}
                  <div style="min-width:0;flex:1;display:flex;flex-direction:column;gap:3px;">
                    <div style="font-size:11px;font-weight:600;color:${theme.textHex};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:0.01em;">
                      ${agency}
                    </div>
                    <div style="display:flex;align-items:baseline;gap:6px;white-space:nowrap;overflow:hidden;">
                      <span style="font-size:15.5px;font-weight:700;color:#0f172a;letter-spacing:0.01em;overflow:hidden;text-overflow:ellipsis;">
                        ${leader}
                      </span>
                      <span style="font-size:11px;font-weight:500;color:#64748b;overflow:hidden;text-overflow:ellipsis;flex-shrink:0;max-width:48%;">
                        ${title}
                      </span>
                    </div>
                    <div style="margin-top:2px;display:flex;align-items:center;gap:5px;overflow:hidden;">
                      <span style="
                        display:inline-flex;
                        align-items:center;
                        gap:5px;
                        padding:1.5px 7px;
                        border-radius:999px;
                        font-size:10.5px;
                        font-weight:600;
                        background:${party.bgHex};
                        color:${party.textHex};
                        border:1px solid ${party.borderHex};
                        max-width:100%;
                        white-space:nowrap;
                        overflow:hidden;
                        text-overflow:ellipsis;
                      ">
                        <span style="width:6px;height:6px;border-radius:999px;background:${party.dotHex};flex-shrink:0;"></span>
                        ${partyLabel}
                      </span>
                      ${historicalBadgeHtml}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          `;
        })
        .buttonContent(({ node }) => {
          const count = node.data._directSubordinates ?? 0;
          const isExpanded = Boolean(node.children);
          const arrow = isExpanded ? "−" : "+";
          const bg = isExpanded ? "#0f172a" : "#ffffff";
          const color = isExpanded ? "#ffffff" : "#334155";
          const border = isExpanded ? "#0f172a" : "#cbd5e1";

          return `
            <div style="
              display:inline-flex;
              align-items:center;
              justify-content:center;
              gap:3px;
              min-width:42px;
              height:24px;
              padding:0 8px;
              border-radius:999px;
              background:${bg};
              color:${color};
              border:1px solid ${border};
              font-size:11px;
              font-weight:700;
              box-shadow:0 2px 6px rgba(15,23,42,0.12);
              font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',system-ui,sans-serif;
            ">
              <span style="font-size:13px;line-height:1;">${arrow}</span>
              <span>${count}</span>
            </div>
          `;
        })
        .nodeButtonWidth(() => 52)
        .nodeButtonHeight(() => 28)
        .nodeButtonX(() => -26)
        .nodeButtonY(() => -14)
        .linkUpdate(function (d) {
          const isHighlighted = Boolean(d.data._upToTheRootHighlighted);
          const theme = getNodeVisualTheme(d.data);
          d3.select(this)
            .attr("stroke", isHighlighted ? theme.accentHex : "#cbd5e1")
            .attr("stroke-width", isHighlighted ? 2.5 : 1.4);
        })
        .nodeUpdate(function () {
          d3.select(this).select(".node-rect").attr("stroke", "none");
        })
        .onNodeClick((node) => {
          const id = node.data.id;
          setSelectedId(id);

          // 若點擊地方縣市相關節點，同步高亮地圖上的對應縣市
          if (id.startsWith("local-")) {
            const matchedCity = TW_22_CITY_OPTIONS.find(
              (c) =>
                id === c.cityNodeId ||
                id === c.govNodeId ||
                id === c.councilNodeId ||
                id.includes(`-${c.slug}-`) ||
                id.endsWith(`-${c.slug}`),
            );
            if (matchedCity) {
              setSelectedCitySlug(matchedCity.slug);
            }
          }

          // 效能優化：若該節點有尚未展開的下層，點擊節點時按需動態展開下一層（絕不一次展開全樹）
          const hasCollapsedChildren =
            Array.isArray(node._children) && node._children.length > 0;

          if (hasCollapsedChildren) {
            const firstChildId = node._children?.[0]?.data.id;
            chart.clearHighlighting().setUpToTheRootHighlighted(id);
            if (firstChildId) {
              chart.setExpanded(firstChildId, true);
            }
            chart.setCentered(id).render();
          } else {
            chart.clearHighlighting().setUpToTheRootHighlighted(id).render();
          }
        });

      chartRef.current = chart;
      setIsChartReady(true);

      // 容器尺寸變化時即時同步 SVG 寬高
      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry || !chartRef.current) return;
        const { width, height } = entry.contentRect;
        if (width > 100 && height > 100) {
          chartRef.current
            .svgWidth(Math.floor(width))
            .svgHeight(Math.floor(height))
            .render();
        }
      });
      resizeObserver.observe(currentWrapper);
    }

    initChart();

    return () => {
      isCancelled = true;
      resizeObserver?.disconnect();
      if (containerEl) {
        containerEl.innerHTML = "";
      }
      chartRef.current = null;
      setIsChartReady(false);
    };
  }, []);

  // 當視圖範圍、資料或篩選條件更新時重繪圖表：預設僅展開前 2–3 層確保 1,800+ 節點極致順暢
  useEffect(() => {
    const chart = chartRef.current;
    if (!isChartReady || !chart) return;

    const baseDepth = getDefaultExpandDepth(viewScope);
    // 若使用者套用精準篩選且結果 <= 85 筆（例如搜尋小黨議員分佈），自動展開讓目標直接呈現
    const expandDepth =
      filteredTree.hasActiveFilter && filteredTree.nodes.length <= 85
        ? 5
        : filteredTree.hasActiveFilter && filteredTree.nodes.length <= 220
          ? 3
          : baseDepth;

    chart.data(filteredTree.nodes).initialExpandLevel(expandDepth).render();

    const pendingId = pendingFocusIdRef.current;
    if (pendingId && filteredTree.nodes.some((n) => n.id === pendingId)) {
      const shouldExpandChildren = pendingExpandChildrenRef.current;
      pendingFocusIdRef.current = null;
      pendingExpandChildrenRef.current = false;
      setSelectedId(pendingId);
      chart.clearHighlighting().setExpanded(pendingId, true);
      if (shouldExpandChildren) {
        const firstChild = filteredTree.nodes.find(
          (n) => n.parentId === pendingId,
        );
        if (firstChild) {
          chart.setExpanded(firstChild.id, true);
        }
      }
      chart
        .setUpToTheRootHighlighted(pendingId)
        .setCentered(pendingId)
        .render();
    } else {
      chart.fit();
    }
  }, [isChartReady, filteredTree, viewScope]);

  // 點擊搜尋框外部時關閉下拉選單
  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(event.target as Node)
      ) {
        setIsSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  // 工具列操作
  const handleZoomIn = () => chartRef.current?.zoomIn();
  const handleZoomOut = () => chartRef.current?.zoomOut();
  const handleFit = () => chartRef.current?.fit();

  const handleExpandTree = () => {
    const chart = chartRef.current;
    if (!chart) return;
    // 大規模 400+ 節點時保護瀏覽器幀率，展開至前 3 層；中小型篩選結果則可一次全展開
    if (filteredTree.nodes.length <= 400) {
      chart.expandAll().fit();
    } else {
      chart.data(filteredTree.nodes).initialExpandLevel(2).render().fit();
    }
  };

  const handleResetDefaultLevels = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart
      .data(filteredTree.nodes)
      .initialExpandLevel(getDefaultExpandDepth(viewScope))
      .clearHighlighting()
      .render()
      .fit();
  };

  const handleCollapseToRoot = () => {
    const chart = chartRef.current;
    if (!chart) return;
    const rootId = viewScope === "local" ? "local-gov-hub" : "president";
    chart.collapseAll().setExpanded(rootId, true).render().fit();
  };

  const handleToggleLayout = () => {
    const nextLayout: OrgChartLayout = layoutMode === "top" ? "left" : "top";
    setLayoutMode(nextLayout);
    chartRef.current?.layout(nextLayout).render().fit();
  };

  const handleToggleCompact = () => {
    const nextCompact = !isCompact;
    setIsCompact(nextCompact);
    chartRef.current?.compact(nextCompact).render().fit();
  };

  const handleSelectSearchResult = (node: GovOfficialNode) => {
    setSearchQuery(`${node.leaderName}（${node.shortName || node.agencyName}）`);
    setIsSearchOpen(false);

    const isLocalNode = node.id.startsWith("local-");
    const needsScopeSwitch =
      (isLocalNode && viewScope === "central") ||
      (!isLocalNode && viewScope === "local");
    const isHiddenByFilter = !filteredTree.nodes.some((n) => n.id === node.id);

    if (needsScopeSwitch || isHiddenByFilter) {
      pendingFocusIdRef.current = node.id;
      if (needsScopeSwitch) {
        setViewScope(isLocalNode ? "local" : "central");
      }
      handleResetFilters();
    } else {
      focusNode(node.id);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setIsSearchOpen(false);
      return;
    }
    if (!searchResults.length) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIsSearchOpen(true);
      setActiveResultIndex((prev) => (prev + 1) % searchResults.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIsSearchOpen(true);
      setActiveResultIndex(
        (prev) => (prev - 1 + searchResults.length) % searchResults.length,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = searchResults[activeResultIndex] ?? searchResults[0];
      if (target) {
        handleSelectSearchResult(target);
      }
    }
  };

  const photoCount = useMemo(
    () =>
      activeData.filter(
        (n) => Boolean(n.photoUrl) && !isEmblemAsset(n.photoUrl),
      ).length,
    [activeData],
  );

  const branchOptions =
    viewScope === "central"
      ? CENTRAL_BRANCH_OPTIONS
      : viewScope === "local"
        ? LOCAL_BRANCH_OPTIONS
        : ALL_BRANCH_OPTIONS;

  const levelOptions = useMemo(
    () => getLevelOptionsForScope(viewScope),
    [viewScope],
  );

  const citiesByRegion = useMemo(() => {
    const map = new Map<TaiwanCityOption["region"], TaiwanCityOption[]>();
    for (const region of TW_CITY_REGIONS) {
      map.set(
        region,
        TW_22_CITY_OPTIONS.filter((c) => c.region === region),
      );
    }
    return map;
  }, []);

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-slate-50 text-slate-900">
      {/* Top Navigation, Scope Switcher, 22-City Jump & Multi-Dimensional Filters */}
      <header className="z-30 shrink-0 border-b border-slate-200/90 bg-white/95 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
          {/* Brand Title */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1e3a5f] text-white shadow-sm">
              <Landmark className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                  台灣中央與地方行政架構互動式人員圖
                </h1>
                <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 sm:inline-block">
                  {DATA_UPDATED_AT}・{data.length.toLocaleString()} 節點（含{" "}
                  {photoCount.toLocaleString()} 張官方頭像）
                </span>
                <span
                  className={`hidden items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium md:inline-flex ${
                    sourceMode === "supabase"
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20"
                      : "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-600/20"
                  }`}
                >
                  <Database className="h-3 w-3" />
                  {sourceMode === "supabase"
                    ? "Supabase 即時同步"
                    : "官方開放資料快照"}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                涵蓋總統府、五院、113 席立委與全臺 22 縣市政府、議會及全體縣市議員
              </p>
            </div>
          </div>

          {/* Search Bar with Dropdown */}
          <div ref={searchBoxRef} className="relative w-full sm:w-80 lg:w-96">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setActiveResultIndex(0);
                  setIsSearchOpen(true);
                }}
                onFocus={() => setIsSearchOpen(true)}
                onKeyDown={handleSearchKeyDown}
                placeholder="搜尋中央部會、立委、22 縣市長、議員或政黨…"
                aria-label="搜尋全國機關、首長、立法委員或縣市議員"
                className="w-full rounded-xl border border-slate-200 bg-slate-50/80 py-2 pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400 transition-all focus:border-[#1e3a5f] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setDebouncedQuery("");
                    setActiveResultIndex(0);
                  }}
                  aria-label="清除搜尋"
                  className="absolute right-2.5 rounded-md p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Search Results Popover */}
            {isSearchOpen && debouncedQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                {searchResults.length > 0 ? (
                  <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto py-1">
                    {searchResults.map((node, idx) => {
                      const theme = getNodeVisualTheme(node);
                      const party = getPartyStyle(node.party);
                      const isActive = idx === activeResultIndex;
                      const isEmblem = isEmblemAsset(node.photoUrl);
                      return (
                        <li key={node.id}>
                          <button
                            type="button"
                            onClick={() => handleSelectSearchResult(node)}
                            onMouseEnter={() => setActiveResultIndex(idx)}
                            className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                              isActive ? "bg-slate-100/90" : "hover:bg-slate-50"
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              {node.photoUrl ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={node.photoUrl}
                                  alt={node.leaderName}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                  }}
                                  className={`h-9 w-9 shrink-0 rounded-lg ${
                                    isEmblem
                                      ? "border border-slate-200 bg-white p-1 object-contain"
                                      : "object-cover object-top"
                                  }`}
                                />
                              ) : (
                                <span
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
                                  style={{
                                    backgroundColor:
                                      theme.avatarBgHex ?? theme.accentHex,
                                    color: theme.avatarTextHex ?? "#ffffff",
                                  }}
                                >
                                  {getLeaderInitial(node.leaderName, node)}
                                </span>
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-sm font-semibold text-slate-900">
                                    {node.leaderName}
                                  </span>
                                  <span className="truncate text-xs text-slate-500">
                                    {node.title}
                                  </span>
                                </div>
                                <div className="truncate text-xs text-slate-500">
                                  {node.agencyName}
                                  {node.constituency &&
                                  !node.agencyName.includes(node.constituency)
                                    ? `・${node.constituency}`
                                    : ""}
                                </div>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${party.badgeClass}`}
                            >
                              {node.party}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <div className="px-4 py-6 text-center text-sm text-slate-500">
                    找不到符合「{debouncedQuery}」的機關、首長、立委或議員
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Row 2: 中央／地方層級快速切換器 + 22 縣市直達跳轉 + 多維度篩選器 */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 bg-slate-50/80 px-4 py-2 lg:px-6">
          <div className="flex flex-wrap items-center gap-2">
            {/* 中央／地方層級快速切換器 */}
            <div
              role="group"
              aria-label="中央與地方層級切換"
              className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs"
            >
              <button
                type="button"
                onClick={() => handleSwitchScope("central")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  viewScope === "central"
                    ? "bg-[#1e3a5f] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Landmark className="h-3.5 w-3.5" />
                <span>中央政府</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    viewScope === "central"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {scopeCounts.central}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchScope("local")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  viewScope === "local"
                    ? "bg-blue-700 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Building2 className="h-3.5 w-3.5" />
                <span>地方 22 縣市</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    viewScope === "local"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {scopeCounts.local.toLocaleString()}
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchScope("all")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  viewScope === "all"
                    ? "bg-slate-900 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                <span>全國架構</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    viewScope === "all"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-500"
                  }`}
                >
                  {scopeCounts.all.toLocaleString()}
                </span>
              </button>
            </div>

            {/* 22 縣市直達跳轉選單 */}
            <div className="inline-flex items-center gap-1 rounded-lg border border-blue-200/80 bg-blue-50/70 px-2 py-0.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-700" />
              <select
                aria-label="22 縣市直達跳轉"
                value={selectedCitySlug}
                onChange={(e) => handleJumpToCity(e.target.value)}
                className="bg-transparent py-0.5 pr-1 text-xs font-semibold text-blue-950 focus:outline-none"
              >
                <option value="">22 縣市直達跳轉…</option>
                {TW_CITY_REGIONS.map((region) => (
                  <optgroup key={region} label={`── ${region} ──`}>
                    {(citiesByRegion.get(region) ?? []).map((city) => (
                      <option key={city.slug} value={city.slug}>
                        {city.name}（政府＋議會）
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            {/* 台灣 22 縣市互動地圖開關按鈕 */}
            <button
              type="button"
              onClick={() => setIsMapOpen((prev) => !prev)}
              aria-pressed={isMapOpen}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-semibold transition-all ${
                isMapOpen
                  ? "border-[#1e3a5f] bg-[#1e3a5f] text-white shadow-xs"
                  : "border-slate-200 bg-white text-slate-700 shadow-2xs hover:border-slate-300 hover:bg-slate-100"
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span>台灣地圖</span>
            </button>

            {/* 任期切換器：現任／現屆 vs 歷史封存任期（2022–2026／歷屆） */}
            <div
              role="group"
              aria-label="任期模式切換"
              className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 shadow-2xs"
            >
              <button
                type="button"
                onClick={() => setTermViewMode("current")}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  termViewMode === "current"
                    ? "bg-emerald-700 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <span>現任／現屆</span>
              </button>
              <button
                type="button"
                onClick={() => setTermViewMode("historical")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  termViewMode === "historical"
                    ? "bg-amber-600 text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <History className="h-3.5 w-3.5" />
                <span>歷史封存任期（2022–2026／歷屆）</span>
                {termResolved.historicalPositionCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                      termViewMode === "historical"
                        ? "bg-white/25 text-white"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {termResolved.historicalPositionCount}
                  </span>
                )}
              </button>
            </div>

            <div className="hidden h-4 w-px bg-slate-200 sm:block" />

            {/* 多維度篩選：層級 / 機關 / 政黨 */}
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              篩選：
            </span>

            <select
              aria-label="依層級篩選"
              value={levelFilter}
              onChange={(e) =>
                setLevelFilter(e.target.value as LevelFilterValue)
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 focus:border-[#1e3a5f] focus:outline-none"
            >
              {levelOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="依機關篩選"
              value={branchFilter}
              onChange={(e) =>
                setBranchFilter(e.target.value as BranchFilterValue)
              }
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 focus:border-[#1e3a5f] focus:outline-none"
            >
              {branchOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="依政黨篩選"
              value={partyFilter}
              onChange={(e) => setPartyFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:border-slate-300 focus:border-[#1e3a5f] focus:outline-none"
            >
              <option value="all">全部政黨（{partyOptions.length} 類）</option>
              {partyOptions.map((opt) => (
                <option key={opt.party} value={opt.party}>
                  {opt.party}（{opt.count}）
                </option>
              ))}
            </select>

            {filteredTree.hasActiveFilter && (
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-[#1e3a5f]/10 px-2.5 py-0.5 text-xs font-semibold text-[#1e3a5f]">
                  符合 {filteredTree.matchedCount} 筆
                </span>
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-3 w-3" />
                  重設
                </button>
              </div>
            )}
          </div>

          {/* 五院快速定位膠囊（中央或全國視圖顯示） */}
          {viewScope !== "local" && (
            <div className="hidden flex-wrap items-center gap-1.5 2xl:flex">
              {QUICK_JUMP_TARGETS.map((target) => {
                const theme = getBranchTheme(target.category);
                const isSelected = selectedId === target.id;
                return (
                  <button
                    key={target.id}
                    type="button"
                    onClick={() => {
                      if (
                        filteredTree.hasActiveFilter &&
                        !filteredTree.nodes.some((n) => n.id === target.id)
                      ) {
                        pendingFocusIdRef.current = target.id;
                        handleResetFilters();
                      } else {
                        focusNode(target.id);
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
                      isSelected
                        ? "border-slate-900 bg-slate-900 text-white shadow-xs"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100/80"
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: isSelected
                          ? "#ffffff"
                          : theme.accentHex,
                      }}
                    />
                    {target.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </header>

      {/* Main Workspace: Org Chart Canvas + Right Detail Sidebar */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Interactive Canvas Area */}
        <main
          ref={chartWrapperRef}
          className="org-canvas-grid relative min-w-0 flex-1 overflow-hidden"
        >
          {/* D3 Org Chart Mount Point */}
          <div ref={containerRef} className="h-full w-full" />

          {/* Interactive Taiwan 22-County Map Floating Drawer */}
          {isMapOpen && (
            <TaiwanCountyMap
              nodesById={allNodesById}
              allNodes={activeData}
              selectedCitySlug={selectedCitySlug}
              onSelectCounty={handleSelectCountyFromMap}
              onClose={() => setIsMapOpen(false)}
            />
          )}

          {/* Loading overlay */}
          {!isChartReady && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-slate-50/80">
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 shadow-sm">
                正在載入全國互動式組織架構圖（{data.length.toLocaleString()} 節點）…
              </div>
            </div>
          )}

          {/* Historical Term Mode Banner */}
          {termViewMode === "historical" && (
            <div className="absolute left-1/2 top-4 z-20 flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center gap-2.5 rounded-xl border border-amber-300/90 bg-amber-50/95 px-4 py-2 text-xs font-medium text-amber-950 shadow-md backdrop-blur-sm">
              <History className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                {termResolved.historicalPositionCount > 0
                  ? `歷史封存任期模式：已切換 ${termResolved.appliedHistoricalCount.toLocaleString()} 個職位顯示卸任首長／民代（標示「歷史任期／已卸任」），無歷史資料之職位暫顯示現任人員`
                  : "目前尚未產生 12/25 交接封存紀錄，無歷史資料之職位暫顯示現任人員"}
                {termResolved.pendingPositionCount > 0
                  ? `（另有 ${termResolved.pendingPositionCount} 筆當選待就職紀錄可於右側面板查看歷任時間軸）`
                  : ""}
              </span>
              <button
                type="button"
                onClick={() => setTermViewMode("current")}
                className="rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100"
              >
                切回現任／現屆
              </button>
            </div>
          )}

          {/* Empty Filter Match Banner */}
          {filteredTree.hasActiveFilter && filteredTree.matchedCount === 0 && (
            <div
              className={`absolute left-1/2 z-20 -translate-x-1/2 rounded-xl border border-amber-200 bg-amber-50/95 px-4 py-2.5 text-xs font-medium text-amber-900 shadow-md backdrop-blur-sm ${
                termViewMode === "historical" ? "top-16" : "top-5"
              }`}
            >
              目前篩選條件下無符合的節點，請調整條件或{" "}
              <button
                type="button"
                onClick={handleResetFilters}
                className="underline hover:text-amber-700"
              >
                重設篩選
              </button>
            </div>
          )}

          {/* Floating Chart Controls (Bottom-Left) */}
          <div className="absolute bottom-4 left-4 z-20 flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white/95 p-1.5 shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={handleZoomIn}
              title="放大"
              aria-label="放大"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleZoomOut}
              title="縮小"
              aria-label="縮小"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-700 transition-colors hover:bg-slate-100"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleFit}
              title="置中適應畫面"
              aria-label="置中適應畫面"
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">適應畫面</span>
            </button>

            <div className="mx-0.5 h-5 w-px bg-slate-200" />

            <button
              type="button"
              onClick={handleResetDefaultLevels}
              title="重設為最佳效能預設展開層級"
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">預設層級</span>
            </button>
            <button
              type="button"
              onClick={handleExpandTree}
              title={
                filteredTree.nodes.length <= 400
                  ? "展開全部節點"
                  : "展開前 3 層（為維持 1,800+ 節點流暢度，更下層請點擊節點按需展開）"
              }
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {filteredTree.nodes.length <= 400 ? "全部展開" : "展開前 3 層"}
              </span>
            </button>
            <button
              type="button"
              onClick={handleCollapseToRoot}
              title="收合至頂層節點"
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">收合</span>
            </button>

            <div className="mx-0.5 h-5 w-px bg-slate-200" />

            <button
              type="button"
              onClick={handleToggleLayout}
              title="切換樹狀方向（直式／橫式）"
              className="flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100"
            >
              {layoutMode === "top" ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 rotate-90" />
              )}
              <span className="hidden md:inline">
                {layoutMode === "top" ? "直式" : "橫式"}
              </span>
            </button>
            <button
              type="button"
              onClick={handleToggleCompact}
              title="切換精簡排列／展開並列"
              className={`flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                isCompact
                  ? "bg-slate-900 text-white"
                  : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              <Columns2 className="h-3.5 w-3.5" />
              <span className="hidden md:inline">
                {isCompact ? "精簡排列" : "展開並列"}
              </span>
            </button>
          </div>

          {/* Performance & Interaction Hint */}
          {!selectedOfficial && isChartReady && (
            <div className="pointer-events-none absolute right-4 top-4 z-10 hidden rounded-xl border border-slate-200/80 bg-white/90 px-3.5 py-2 text-xs text-slate-600 shadow-sm backdrop-blur-sm sm:block">
              {viewScope === "local"
                ? "預設展開 22 縣市總覽・點擊任一縣市展開政府與議會，再點擊黨團查看全體議員"
                : viewScope === "central"
                  ? "預設展開前 3 層・點擊部會或立院黨團節點展開下層署局與 113 席立委"
                  : "預設展開前 2 層（1,800+ 節點效能最佳化）・點擊五院／22 縣市或使用上方直達選單按需展開"}
            </div>
          )}
        </main>

        {/* Mobile Backdrop */}
        {selectedOfficial && (
          <div
            onClick={handleCloseSidebar}
            className="fixed inset-0 z-30 bg-slate-900/25 backdrop-blur-[1px] lg:hidden"
            aria-hidden="true"
          />
        )}

        {/* Right Detail Sidebar */}
        <OfficialSidebar
          official={selectedOfficial}
          allNodes={scopedNodes}
          nodesById={allNodesById}
          onSelectNode={focusNode}
          onClose={handleCloseSidebar}
        />
      </div>
    </div>
  );
}
