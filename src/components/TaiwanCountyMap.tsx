"use client";

import { useMemo, useState } from "react";
import {
  Building2,
  ChevronRight,
  History,
  Landmark,
  MapPin,
  Users,
  X,
} from "lucide-react";
import {
  TW_22_CITY_OPTIONS,
  type TaiwanCityOption,
} from "@/data/tw-22-cities";
import type { GovOfficialNode } from "@/data/tw-central-gov";
import {
  getLeaderInitial,
  getPartyStyle,
  isEmblemAsset,
  normalizePartyName,
} from "@/lib/gov-theme";

export interface TaiwanCountyMapProps {
  /** 目前視圖套用任期模式後的完整節點表 */
  nodesById: Map<string, GovOfficialNode>;
  /** 全部節點陣列（供統計各縣市局處、公所與議員席次） */
  allNodes: GovOfficialNode[];
  /** 目前選取的縣市 slug */
  selectedCitySlug: string;
  /** 點擊縣市時觸發：自動展開該縣市政府／議會／鄉鎮市區分組、平滑置中並開啟首長詳情 */
  onSelectCounty: (
    city: TaiwanCityOption,
    targetKind?: "gov" | "council" | "districts",
  ) => void;
  /** 關閉地圖面板 */
  onClose: () => void;
}

interface CountyMapGeometry {
  slug: string;
  shortLabel: string;
  /** SVG path d 屬性（本島或多島嶼輪廓） */
  path: string;
  /** 地圖上文字標籤座標 */
  labelX: number;
  labelY: number;
  /** 小面積都會區引線起點與文字錨點（選用） */
  callout?: {
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    align: "start" | "end";
  };
  /** 離島插圖框（選用） */
  insetBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
    subtitle: string;
  };
  /** 是否為內嵌都會（需於上層繪製避免被外圍縣市遮蓋） */
  isEnclave?: boolean;
}

/**
 * 台灣 22 縣市互動 SVG 幾何定義（本島 19 縣市無縫拼接 + 3 離島插圖框）
 * 座標空間：viewBox="0 0 370 490"
 */
const TAIWAN_22_GEOMETRIES: CountyMapGeometry[] = [
  // ======================== 離島三縣（左側插圖框） ========================
  {
    slug: "lienchiang",
    shortLabel: "連江",
    path: "M 36 58 L 52 52 L 60 58 L 54 68 L 38 66 Z M 68 44 L 80 40 L 84 48 L 72 52 Z M 30 74 L 42 73 L 44 80 L 32 81 Z",
    labelX: 59,
    labelY: 37,
    insetBox: { x: 12, y: 20, width: 94, height: 70, subtitle: "馬祖列島" },
  },
  {
    slug: "kinmen",
    shortLabel: "金門",
    path: "M 32 138 L 48 132 L 58 137 L 74 130 L 84 138 L 78 152 L 62 148 L 50 148 L 36 154 L 28 146 Z M 22 148 L 28 146 L 29 154 L 21 155 Z",
    labelX: 59,
    labelY: 119,
    insetBox: { x: 12, y: 102, width: 94, height: 70, subtitle: "金門群島" },
  },
  {
    slug: "penghu",
    shortLabel: "澎湖",
    path: "M 46 276 L 64 270 L 74 280 L 68 298 L 54 302 L 48 290 Z M 32 286 L 41 282 L 42 294 L 33 296 Z M 46 312 L 58 312 L 56 320 L 45 319 Z",
    labelX: 59,
    labelY: 257,
    insetBox: { x: 12, y: 240, width: 94, height: 90, subtitle: "澎湖群島" },
  },

  // ======================== 本島 19 縣市（底層大面積縣市） ========================
  {
    slug: "new-taipei",
    shortLabel: "新北",
    path: "M 240 46 L 252 30 L 266 22 L 282 28 L 279 42 L 288 52 L 304 48 L 324 56 L 314 72 L 286 88 L 266 98 L 250 80 Z",
    labelX: 288,
    labelY: 73,
  },
  {
    slug: "yilan",
    shortLabel: "宜蘭",
    path: "M 324 56 L 314 72 L 286 88 L 266 98 L 260 120 L 264 144 L 308 148 L 314 118 L 308 92 Z",
    labelX: 292,
    labelY: 118,
  },
  {
    slug: "taoyuan",
    shortLabel: "桃園",
    path: "M 208 66 L 224 54 L 240 46 L 250 80 L 266 98 L 260 120 L 240 112 L 222 92 Z",
    labelX: 235,
    labelY: 82,
  },
  {
    slug: "hsinchu-county",
    shortLabel: "竹縣",
    path: "M 198 78 L 208 66 L 222 92 L 240 112 L 260 120 L 264 144 L 242 146 L 218 132 L 194 116 L 186 102 L 191 90 Z",
    labelX: 229,
    labelY: 122,
  },
  {
    slug: "miaoli",
    shortLabel: "苗栗",
    path: "M 186 102 L 194 116 L 218 132 L 242 146 L 248 162 L 216 168 L 188 164 L 166 156 L 174 128 Z",
    labelX: 204,
    labelY: 148,
  },
  {
    slug: "taichung",
    shortLabel: "臺中",
    path: "M 166 156 L 188 164 L 216 168 L 248 162 L 264 144 L 268 174 L 244 194 L 206 200 L 176 198 L 152 188 L 158 170 Z",
    labelX: 206,
    labelY: 182,
  },
  {
    slug: "changhua",
    shortLabel: "彰化",
    path: "M 152 188 L 176 198 L 182 234 L 136 236 L 138 210 Z",
    labelX: 160,
    labelY: 218,
  },
  {
    slug: "nantou",
    shortLabel: "南投",
    path: "M 176 198 L 206 200 L 244 194 L 268 174 L 256 252 L 230 272 L 196 266 L 184 250 L 182 234 Z",
    labelX: 222,
    labelY: 234,
  },
  {
    slug: "yunlin",
    shortLabel: "雲林",
    path: "M 136 236 L 182 234 L 184 250 L 196 266 L 174 272 L 126 274 L 128 254 Z",
    labelX: 156,
    labelY: 256,
  },
  {
    slug: "chiayi-county",
    shortLabel: "嘉縣",
    path: "M 126 274 L 174 272 L 196 266 L 230 272 L 216 298 L 188 306 L 156 304 L 122 302 L 122 286 Z",
    labelX: 198,
    labelY: 288,
  },
  {
    slug: "tainan",
    shortLabel: "臺南",
    path: "M 122 302 L 156 304 L 188 306 L 194 326 L 174 354 L 132 356 L 118 336 Z",
    labelX: 155,
    labelY: 332,
  },
  {
    slug: "kaohsiung",
    shortLabel: "高雄",
    path: "M 132 356 L 174 354 L 194 326 L 188 306 L 216 298 L 230 272 L 240 288 L 226 344 L 192 376 L 168 404 L 146 386 Z",
    labelX: 188,
    labelY: 356,
  },
  {
    slug: "pingtung",
    shortLabel: "屏東",
    path: "M 168 404 L 192 376 L 226 344 L 232 378 L 222 424 L 224 466 L 206 472 L 198 444 L 184 418 Z",
    labelX: 206,
    labelY: 416,
  },
  {
    slug: "hualien",
    shortLabel: "花蓮",
    path: "M 308 148 L 264 144 L 268 174 L 256 252 L 230 272 L 240 288 L 276 292 L 294 232 L 306 182 Z",
    labelX: 277,
    labelY: 222,
  },
  {
    slug: "taitung",
    shortLabel: "臺東",
    path: "M 276 292 L 240 288 L 226 344 L 232 378 L 222 424 L 240 412 L 256 366 L 270 330 Z",
    labelX: 249,
    labelY: 354,
  },

  // ======================== 內嵌或小面積都會（上層繪製＋引線標示） ========================
  {
    slug: "keelung",
    shortLabel: "基隆",
    path: "M 282 28 L 302 34 L 304 48 L 288 52 L 279 42 Z",
    labelX: 292,
    labelY: 42,
    isEnclave: true,
    callout: { fromX: 300, fromY: 36, toX: 326, toY: 28, align: "start" },
  },
  {
    slug: "taipei",
    shortLabel: "臺北",
    path: "M 260 44 L 276 44 L 281 58 L 271 69 L 256 65 L 254 52 Z",
    labelX: 267,
    labelY: 57,
    isEnclave: true,
    callout: { fromX: 264, fromY: 44, toX: 222, toY: 26, align: "end" },
  },
  {
    slug: "hsinchu-city",
    shortLabel: "竹市",
    path: "M 191 90 L 207 88 L 212 102 L 198 108 L 186 102 Z",
    labelX: 199,
    labelY: 98,
    isEnclave: true,
    callout: { fromX: 189, fromY: 96, toX: 154, toY: 88, align: "end" },
  },
  {
    slug: "chiayi-city",
    shortLabel: "嘉市",
    path: "M 154 278 L 175 278 L 177 294 L 154 294 Z",
    labelX: 165,
    labelY: 287,
    isEnclave: true,
    callout: { fromX: 154, fromY: 286, toX: 114, toY: 362, align: "end" },
  },
];

interface CountySummary {
  city: TaiwanCityOption;
  govNode: GovOfficialNode | undefined;
  councilNode: GovOfficialNode | undefined;
  mayorName: string;
  mayorTitle: string;
  party: string;
  photoUrl: string;
  isHistorical: boolean;
  termLabel: string;
  bureauCount: number;
  townshipCount: number;
  councilorCount: number;
  speakerName: string;
}

export function TaiwanCountyMap({
  nodesById,
  allNodes,
  selectedCitySlug,
  onSelectCounty,
  onClose,
}: TaiwanCountyMapProps) {
  const [hoveredSlug, setHoveredSlug] = useState<string>("");

  // 預先彙整 22 縣市首長、政黨、一級局處數、鄉鎮市區公所數與議會席次
  const countySummaries = useMemo(() => {
    const bureauCountBySlug = new Map<string, number>();
    const townshipCountBySlug = new Map<string, number>();
    const councilorCountBySlug = new Map<string, number>();

    for (const node of allNodes) {
      if (node.id.startsWith("local-bureau-")) {
        for (const c of TW_22_CITY_OPTIONS) {
          if (node.parentId === c.govNodeId) {
            bureauCountBySlug.set(
              c.slug,
              (bureauCountBySlug.get(c.slug) ?? 0) + 1,
            );
            break;
          }
        }
      } else if (node.id.startsWith("local-district-")) {
        for (const c of TW_22_CITY_OPTIONS) {
          if (node.id.startsWith(`local-district-${c.slug}-`)) {
            townshipCountBySlug.set(
              c.slug,
              (townshipCountBySlug.get(c.slug) ?? 0) + 1,
            );
            break;
          }
        }
      } else if (
        node.id.startsWith("local-councilor-") ||
        node.id.startsWith("local-council-") ||
        node.id.startsWith("local-deputy-speaker-")
      ) {
        for (const c of TW_22_CITY_OPTIONS) {
          if (
            node.id === c.councilNodeId ||
            node.id === `local-deputy-speaker-${c.slug}` ||
            node.id.startsWith(`local-councilor-${c.slug}-`)
          ) {
            councilorCountBySlug.set(
              c.slug,
              (councilorCountBySlug.get(c.slug) ?? 0) + 1,
            );
            break;
          }
        }
      }
    }

    const map = new Map<string, CountySummary>();
    for (const city of TW_22_CITY_OPTIONS) {
      const govNode = nodesById.get(city.govNodeId);
      const councilNode = nodesById.get(city.councilNodeId);
      const party = normalizePartyName(govNode?.party ?? "無黨籍");
      map.set(city.slug, {
        city,
        govNode,
        councilNode,
        mayorName: govNode?.leaderName ?? "—",
        mayorTitle: govNode?.title ?? (city.tier === "直轄市" ? "市長" : city.tier === "市" ? "市長" : "縣長"),
        party,
        photoUrl: govNode?.photoUrl ?? "",
        isHistorical: Boolean(govNode?.isHistoricalView),
        termLabel: govNode?.termLabel ?? "",
        bureauCount: bureauCountBySlug.get(city.slug) ?? 0,
        townshipCount: townshipCountBySlug.get(city.slug) ?? 0,
        councilorCount: councilorCountBySlug.get(city.slug) ?? 0,
        speakerName: councilNode?.leaderName ?? "—",
      });
    }
    return map;
  }, [nodesById, allNodes]);

  // 22 縣市首長政黨席次統計（供地圖底部圖例呈現）
  const mayorPartyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const summary of countySummaries.values()) {
      counts.set(summary.party, (counts.get(summary.party) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [countySummaries]);

  const activeSlug = hoveredSlug || selectedCitySlug || "taipei";
  const activeSummary = countySummaries.get(activeSlug);
  const activePartyStyle = getPartyStyle(activeSummary?.party ?? "無黨籍");
  const showActivePhoto =
    Boolean(activeSummary?.photoUrl) &&
    !isEmblemAsset(activeSummary?.photoUrl ?? "");

  return (
    <aside
      aria-label="台灣 22 縣市互動地圖面板"
      className="absolute left-3 top-3 z-25 flex max-h-[calc(100%-74px)] w-[350px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white/95 shadow-xl backdrop-blur-md sm:w-[376px]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1e3a5f] text-white">
            <MapPin className="h-3.5 w-3.5" />
          </div>
          <div>
            <h2 className="text-xs font-bold tracking-tight text-slate-900 sm:text-sm">
              台灣 22 縣市互動地圖
            </h2>
            <p className="text-[11px] text-slate-500">
              點擊縣市自動展開政府局處、議會與鄉鎮市區公所
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="收合地圖面板"
          aria-label="收合地圖面板"
          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Map + Info Body */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3">
        {/* Interactive SVG Map */}
        <div className="relative overflow-hidden rounded-xl border border-sky-100 bg-gradient-to-b from-sky-50/75 via-sky-50/40 to-slate-50/80 p-1.5">
          <svg
            viewBox="0 0 370 490"
            role="img"
            aria-label="台灣 22 縣市行政區互動地圖"
            className="mx-auto h-[300px] w-full select-none sm:h-[325px]"
          >
            {/* 離島插圖框背景 */}
            {TAIWAN_22_GEOMETRIES.filter((g) => Boolean(g.insetBox)).map((g) => {
              const box = g.insetBox!;
              const isSelected = selectedCitySlug === g.slug;
              const isHovered = hoveredSlug === g.slug;
              return (
                <g key={`inset-${g.slug}`}>
                  <rect
                    x={box.x}
                    y={box.y}
                    width={box.width}
                    height={box.height}
                    rx={8}
                    fill="#ffffff"
                    fillOpacity={0.85}
                    stroke={
                      isSelected
                        ? "#0f172a"
                        : isHovered
                          ? "#3b82f6"
                          : "#cbd5e1"
                    }
                    strokeWidth={isSelected ? 1.8 : 1}
                    strokeDasharray={isSelected ? undefined : "3 2"}
                  />
                  <text
                    x={box.x + 7}
                    y={box.y + 14}
                    fontSize="9.5"
                    fontWeight="600"
                    fill="#64748b"
                  >
                    {box.subtitle}
                  </text>
                </g>
              );
            })}

            {/* 22 縣市區塊 */}
            {TAIWAN_22_GEOMETRIES.map((geo) => {
              const summary = countySummaries.get(geo.slug);
              if (!summary) return null;
              const partyStyle = getPartyStyle(summary.party);
              const isSelected = selectedCitySlug === geo.slug;
              const isHovered = hoveredSlug === geo.slug;
              const fillHex = partyStyle.accentHex || partyStyle.dotHex;

              return (
                <g
                  key={geo.slug}
                  role="button"
                  tabIndex={0}
                  aria-label={`${summary.city.name}（${summary.mayorTitle} ${summary.mayorName}・${summary.party}）`}
                  onClick={() => onSelectCounty(summary.city, "gov")}
                  onMouseEnter={() => setHoveredSlug(geo.slug)}
                  onMouseLeave={() => setHoveredSlug("")}
                  onFocus={() => setHoveredSlug(geo.slug)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSelectCounty(summary.city, "gov");
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <path
                    d={geo.path}
                    fill={fillHex}
                    fillOpacity={
                      isSelected ? 0.96 : isHovered ? 0.88 : 0.72
                    }
                    stroke={
                      isSelected
                        ? "#0f172a"
                        : isHovered
                          ? "#ffffff"
                          : "#ffffff"
                    }
                    strokeWidth={
                      isSelected
                        ? 2.4
                        : isHovered
                          ? 1.8
                          : geo.isEnclave
                            ? 1.4
                            : 1.1
                    }
                    strokeLinejoin="round"
                    style={{
                      transition: "fill-opacity 150ms ease, stroke-width 150ms ease",
                      filter: isSelected
                        ? "drop-shadow(0 2px 6px rgba(15,23,42,0.28))"
                        : undefined,
                    }}
                  />

                  {/* 小面積都會區引線（基隆、臺北、新竹市、嘉義市） */}
                  {geo.callout ? (
                    <g pointerEvents="none">
                      <line
                        x1={geo.callout.fromX}
                        y1={geo.callout.fromY}
                        x2={geo.callout.toX}
                        y2={geo.callout.toY}
                        stroke={isSelected ? "#0f172a" : "#475569"}
                        strokeWidth={isSelected ? 1.5 : 1}
                      />
                      <circle
                        cx={geo.callout.fromX}
                        cy={geo.callout.fromY}
                        r={2}
                        fill={isSelected ? "#0f172a" : "#475569"}
                      />
                      <text
                        x={
                          geo.callout.align === "start"
                            ? geo.callout.toX + 3
                            : geo.callout.toX - 3
                        }
                        y={geo.callout.toY + 3}
                        textAnchor={geo.callout.align}
                        fontSize="10.5"
                        fontWeight={isSelected || isHovered ? "800" : "700"}
                        fill={isSelected ? "#0f172a" : "#1e293b"}
                        style={{
                          paintOrder: "stroke",
                          stroke: "#ffffff",
                          strokeWidth: 3,
                          strokeLinejoin: "round",
                        }}
                      >
                        {geo.shortLabel}
                      </text>
                    </g>
                  ) : (
                    <text
                      x={geo.labelX}
                      y={geo.labelY}
                      textAnchor="middle"
                      pointerEvents="none"
                      fontSize={geo.insetBox ? "10.5" : "10"}
                      fontWeight={isSelected || isHovered ? "800" : "700"}
                      fill="#ffffff"
                      style={{
                        paintOrder: "stroke",
                        stroke: isSelected ? "#0f172a" : "rgba(15,23,42,0.65)",
                        strokeWidth: 2.6,
                        strokeLinejoin: "round",
                      }}
                    >
                      {geo.shortLabel}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>

          {/* 都會區與離島快速點擊膠囊（方便手機與小區塊精準點選） */}
          <div className="mt-1 flex flex-wrap items-center justify-center gap-1 border-t border-sky-100/80 pt-1.5">
            {[
              "keelung",
              "taipei",
              "hsinchu-city",
              "chiayi-city",
              "penghu",
              "kinmen",
              "lienchiang",
            ].map((slug) => {
              const summary = countySummaries.get(slug);
              if (!summary) return null;
              const isSelected = selectedCitySlug === slug;
              const pStyle = getPartyStyle(summary.party);
              return (
                <button
                  key={`quick-${slug}`}
                  type="button"
                  onMouseEnter={() => setHoveredSlug(slug)}
                  onMouseLeave={() => setHoveredSlug("")}
                  onClick={() => onSelectCounty(summary.city, "gov")}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-all ${
                    isSelected
                      ? "bg-slate-900 text-white shadow-2xs"
                      : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: isSelected ? "#ffffff" : pStyle.dotHex,
                    }}
                  />
                  {summary.city.name}
                </button>
              );
            })}
          </div>
        </div>

        {/* 政黨色系圖例 */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 px-0.5">
          {mayorPartyCounts.map(([partyName, count]) => {
            const pStyle = getPartyStyle(partyName);
            return (
              <span
                key={partyName}
                className="inline-flex items-center gap-1 rounded-full border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: pStyle.accentHex || pStyle.dotHex }}
                />
                <span>{partyName}</span>
                <span className="font-bold text-slate-900">{count}</span>
              </span>
            );
          })}
        </div>

        {/* 懸浮／選取縣市即時資訊卡 */}
        {activeSummary && (
          <div className="mt-2.5 rounded-xl border border-slate-200/90 bg-slate-50/80 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                {showActivePhoto ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={activeSummary.photoUrl}
                    alt={activeSummary.mayorName}
                    referrerPolicy="no-referrer"
                    className="h-11 w-11 shrink-0 rounded-xl object-cover object-top ring-1 ring-slate-200"
                  />
                ) : (
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white"
                    style={{
                      backgroundColor:
                        activePartyStyle.accentHex || activePartyStyle.dotHex,
                    }}
                  >
                    {getLeaderInitial(
                      activeSummary.mayorName,
                      activeSummary.govNode,
                    )}
                  </span>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-bold text-slate-900">
                      {activeSummary.city.name}
                    </span>
                    <span className="rounded bg-slate-200/70 px-1.5 py-0.2 text-[10px] font-semibold text-slate-700">
                      {activeSummary.city.tier}
                    </span>
                    {activeSummary.isHistorical && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] font-semibold text-amber-900">
                        <History className="h-2.5 w-2.5" />
                        歷史任期
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold text-slate-800">
                      {activeSummary.mayorTitle}：{activeSummary.mayorName}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.2 text-[10.5px] font-semibold ring-1 ring-inset ${activePartyStyle.badgeClass}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${activePartyStyle.dotClass}`}
                      />
                      {activeSummary.party}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* 轄下局處／鄉鎮市區公所／議會統計與一鍵定位按鈕 */}
            <div className="mt-2.5 grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onSelectCounty(activeSummary.city, "gov")}
                className="flex flex-col items-start rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-left transition-colors hover:border-blue-300 hover:bg-blue-50/40"
              >
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500">
                  <Building2 className="h-3 w-3 text-blue-600" />
                  一級局處
                </span>
                <span className="mt-0.5 flex w-full items-center justify-between text-xs font-bold text-slate-900">
                  <span>{activeSummary.bureauCount} 局處</span>
                  <ChevronRight className="h-3 w-3 text-slate-400" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => onSelectCounty(activeSummary.city, "districts")}
                className="flex flex-col items-start rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-left transition-colors hover:border-teal-300 hover:bg-teal-50/40"
              >
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500">
                  <Landmark className="h-3 w-3 text-teal-600" />
                  鄉鎮市區
                </span>
                <span className="mt-0.5 flex w-full items-center justify-between text-xs font-bold text-slate-900">
                  <span>{activeSummary.townshipCount} 公所</span>
                  <ChevronRight className="h-3 w-3 text-slate-400" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => onSelectCounty(activeSummary.city, "council")}
                className="flex flex-col items-start rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-left transition-colors hover:border-rose-300 hover:bg-rose-50/40"
              >
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-500">
                  <Users className="h-3 w-3 text-rose-600" />
                  縣市議會
                </span>
                <span className="mt-0.5 flex w-full items-center justify-between text-xs font-bold text-slate-900">
                  <span>{activeSummary.councilorCount} 席</span>
                  <ChevronRight className="h-3 w-3 text-slate-400" />
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
