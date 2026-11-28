/**
 * 台灣中央行政架構自動化官方資料抓取、頭像本地快取與 Supabase 同步腳本（大補完版）
 *
 * 串接來源：
 *   1. 政府資料開放平臺 (data.gov.tw) Dataset 7307：行政院所屬中央及地方機關代碼（用以校對官方機關代碼與聯絡資訊）
 *   2. 立法院開放資料平台 (data.ly.gov.tw) ID9：第 11 屆全體 113 席立法委員基本資料（含選區、政黨、學經歷與官方大頭照）
 *   3. Wikimedia Commons / 中文維基百科 API：自動補齊總統、副總統、五院正副院長、各部會首長、署局長、考試委員與監察委員肖像
 *   4. 完整中央核心名錄（總統府、五院、行政院部會與三級署局、司法院、考試院第14屆考試委員、監察院第6屆監察委員）
 *
 * 圖片穩定機制：
 *   - 下載並驗證所有真實人物大頭照存入 `public/avatars/<id>.<ext>`
 *   - 立法院黨團節點套用專屬向量黨徽 `/emblems/{kmt,dpp,tpp,ind}.svg`
 *   - 同步寫入 Supabase 四張資料表並清除過時無名佔位紀錄，最後輸出完整度稽核報告
 *
 * 執行方式：
 *   npm run sync:gov                  (沿用已快取頭像，僅補抓新頭像)
 *   npm run sync:gov -- --refresh     (強制重新下載全部頭像)
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  TW_CENTRAL_GOV_DATA,
  type GovOfficialNode,
} from "../src/data/tw-central-gov";
import { EXECUTIVE_AND_PRESIDENTIAL_EXTENDED_NODES } from "../src/data/tw-executive-extended";
import { FIVE_YUAN_EXTENDED_NODES } from "../src/data/tw-five-yuan-members";

const DGPA_DATASET_API = "https://data.gov.tw/api/v2/rest/dataset/7307";
const DGPA_FALLBACK_CSV = "https://www.dgpa.gov.tw/open/code/orglist.csv";
const LY_TERM11_API =
  "https://data.ly.gov.tw/odw/ID9Action.action?term=11&fileType=json";
const WIKI_ZH_API = "https://zh.wikipedia.org/w/api.php";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const USER_AGENT = "tw-gov-chart-sync/3.0 (https://github.com/tw-gov-chart)";

/** 分組容器節點（非個人首長節點） */
const GROUP_CONTAINER_IDS = new Set([
  "ly-caucus-kmt",
  "ly-caucus-dpp",
  "ly-caucus-tpp",
  "ly-caucus-ind",
  "judicial-justices",
  "exam-committee-14",
  "cy-committee-6",
]);

/**
 * 正式公開官方徽章／標誌來源清單（僅使用網路上可驗證之正式公開徽章，絕不自繪圖案；
 * 找不到正式徽章之分組節點如無黨籍、考試委員則留空，維持原生字首方塊）。
 */
const OFFICIAL_GROUP_EMBLEM_URLS: Record<string, string> = {
  "ly-caucus-kmt":
    "https://upload.wikimedia.org/wikipedia/commons/a/a1/Emblem_of_the_Kuomintang.svg",
  "ly-caucus-dpp":
    "https://upload.wikimedia.org/wikipedia/commons/9/9e/The_Democratic_Progressive_Party_Logo.svg",
  "ly-caucus-tpp":
    "https://upload.wikimedia.org/wikipedia/commons/3/3c/Emblem_of_Taiwan_People%27s_Party_2019_Logo_Only.svg",
  "judicial-justices":
    "https://cons.judicial.gov.tw/appiconmaker.co/size/favicon-196x196.png",
  "cy-committee-6":
    "https://upload.wikimedia.org/wikipedia/commons/c/c1/Emblem_of_Control_Yuan_%282021%29.svg",
};

/**
 * 針對維基百科同名消歧義條目指定精準條目標題
 */
const WIKI_TITLE_OVERRIDES: Record<string, string> = {
  moc: "李遠_(作家)",
  mos: "李洋_(羽球運動員)",
  "control-yuan": "李鴻鈞_(政治人物)",
  cbc: "楊金龍_(臺灣)",
  "judicial-vp": "謝銘洋",
  "exam-mem-14-06": "伊萬·納威",
  "cy-mem-6-18": "鴻義章",
  "cy-mem-6-05": "田秋堇",
  "cy-mem-6-14": "葉宜津",
  "cy-mem-6-15": "趙永清",
  "cy-mem-6-20": "賴振昌",
  "cy-mem-6-21": "蘇麗瓊",
  "cy-mem-6-24": "范巽綠",
  "cy-mem-6-26": "林盛豐",
  "exam-mem-14-01": "邱文彥",
  "exam-mem-14-02": "鄧家基",
  "exam-mem-14-03": "王秀紅",
  "academia-sinica": "陳建仁",
  "academia-historica": "陳翠蓮",
  "po-depsecgen-1": "何志偉",
  vac: "嚴德發",
  dgbas: "陳淑姿",
  dgpa: "蘇俊榮",
  npm: "蕭宗煌",
  pcc: "陳金德",
  cec: "游盈隆",
  ftc: "李鎂",
  nusc: "陳明真",
  moex: "劉孟奇",
  mocs: "施能傑",
  "audit-ministry": "陳瑞敏",
  nhrc: "紀惠容",
  "cy-mem-6-08": "紀惠容",
  "disciplinary-court": "林輝煌",
};

/**
 * 針對 Wikimedia Commons 已收錄官方肖像之首長、大法官與監察委員指定精準檔名
 */
const COMMONS_FILE_OVERRIDES: Record<string, string> = {
  "control-yuan": "File:2025.02.10 監察院副院長李鴻鈞.jpg",
  cbc: "File:央行總裁楊金龍.jpg",
  moc: "File:李遠部長.jpg",
  "oac-cga": "File:海洋委員會海巡署署長張忠龍.jpg",
  "judicial-justice-03": "File:Yang Hui-chin 楊惠欽.jpg",
  "disciplinary-court": "File:林輝煌秘書長.jpg",
  "audit-ministry": "File:陳瑞敏審計長.jpg",
  nhrc: "File:05.15 副總統主持「第九屆總統文化獎徵選起跑記者會」，召集人紀惠容闡述各獎項之內涵 (34669729575).jpg",
  "cy-mem-6-08":
    "File:05.15 副總統主持「第九屆總統文化獎徵選起跑記者會」，召集人紀惠容闡述各獎項之內涵 (34669729575).jpg",
  "cy-mem-6-13": "File:葉大華.jpg",
  "cy-mem-6-15": "File:趙永清副主任委員.jpg",
  dgbas: "File:臺南市政府研究發展考核委員會主任委員陳淑姿.jpg",
  ftc: "File:李鎂主任委員.jpg",
  nusc: "File:05.26 總統接見「台灣客家聯盟協會理監事幹部」，聆聽「台灣客家聯盟協會」理事長陳明真致詞 (34735175132).jpg",
};

interface RawDgpaRow {
  code: string;
  name: string;
  address: string;
  phone: string;
  parentCode: string;
  parentName: string;
  level: number;
}

interface RawLegislator {
  term: string;
  name: string;
  party: string;
  areaName: string;
  committee?: string;
  onboardDate?: string;
  degree?: string;
  experience?: string;
  picUrl?: string;
  leaveFlag?: string;
}

interface SnapshotFile {
  syncedAt: string;
  sources: {
    dgpaDatasetApi: string;
    dgpaCsvUrl: string;
    lyApi: string;
    wikimediaApi: string;
  };
  stats: {
    totalNodes: number;
    personNodes: number;
    groupNodes: number;
    activeLegislators: number;
    examMembers: number;
    controlMembers: number;
    withLocalAvatars: number;
    withPartyEmblems: number;
    missingLeaderNameCount: number;
    missingPhotoCount: number;
  };
  nodes: GovOfficialNode[];
}

function loadEnvLocal(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function normalizeSupabaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
}

function normalizeRemotePhotoUrl(raw?: string): string {
  if (!raw) return "";
  return raw
    .trim()
    .replace(/^http:\/\//i, "https://")
    .replace(/(https?:\/\/[^/]+)\/+/i, "$1/");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function splitBioLines(raw?: string): string[] {
  if (!raw) return [];
  const normalized = raw
    .replace(/\r\n/g, "\n")
    .replace(/[；;、\n]+/g, "\n")
    .trim();

  const items = normalized
    .split("\n")
    .map((s) => s.replace(/^[\d.\s•●・\-]+/, "").trim())
    .filter((s) => s.length >= 2);

  return Array.from(new Set(items)).slice(0, 12);
}

function extractLatestCommittee(raw?: string): string {
  if (!raw) return "";
  const parts = raw
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return "";
  const latest = parts[parts.length - 1];
  const colonIdx = latest.indexOf("：");
  return colonIdx >= 0 ? latest.slice(colonIdx + 1).trim() : latest;
}

async function fetchDgpaAgencies(): Promise<{
  csvUrl: string;
  byCode: Map<string, RawDgpaRow>;
}> {
  let csvUrl = DGPA_FALLBACK_CSV;

  try {
    console.log(`[1/6] 查詢政府資料開放平臺詮釋資料：${DGPA_DATASET_API}`);
    const metaRes = await fetch(DGPA_DATASET_API, {
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": USER_AGENT },
    });
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as {
        result?: {
          distribution?: Array<{
            resourceFormat?: string;
            resourceDownloadUrl?: string;
          }>;
        };
      };
      const csvDist = meta.result?.distribution?.find(
        (d) => (d.resourceFormat ?? "").toUpperCase() === "CSV",
      );
      if (csvDist?.resourceDownloadUrl) {
        csvUrl = csvDist.resourceDownloadUrl;
      }
    }
  } catch (err) {
    console.warn("  ⚠️ 無法讀取 data.gov.tw 詮釋資料，改用預設 CSV 網址：", err);
  }

  console.log(`[2/6] 下載人事行政總處官方機關代碼檔：${csvUrl}`);
  const csvRes = await fetch(csvUrl, {
    signal: AbortSignal.timeout(25000),
    headers: { "User-Agent": USER_AGENT },
  });
  if (!csvRes.ok) {
    throw new Error(`下載機關代碼 CSV 失敗：HTTP ${csvRes.status}`);
  }

  const csvText = await csvRes.text();
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const byCode = new Map<string, RawDgpaRow>();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 13) continue;
    if (cols[12] === "是") continue;

    byCode.set(cols[0], {
      code: cols[0],
      name: cols[1],
      address: cols[4] ?? "",
      phone: cols[5] ?? "",
      parentCode: cols[6] ?? "",
      parentName: cols[7] ?? "",
      level: Number.parseInt(cols[11] ?? "0", 10) || 0,
    });
  }

  console.log(`  ✓ 解析完成，共載入 ${byCode.size} 筆現行有效官方機關代碼`);
  return { csvUrl, byCode };
}

async function fetchLegislatorsTerm11(): Promise<RawLegislator[]> {
  console.log(`[3/6] 抓取立法院開放資料平台第 11 屆全體立委：${LY_TERM11_API}`);
  const res = await fetch(LY_TERM11_API, {
    signal: AbortSignal.timeout(20000),
    headers: { "User-Agent": USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`抓取立法院開放資料失敗：HTTP ${res.status}`);
  }

  const rawText = (await res.text()).trim();
  const payload = JSON.parse(rawText) as { dataList?: RawLegislator[] };
  const all = payload.dataList ?? [];
  const active = all.filter((m) => m.leaveFlag !== "是");

  console.log(
    `  ✓ 取得第 11 屆立委總紀錄 ${all.length} 筆，現任有效席次 ${active.length} 席`,
  );
  return active;
}

function buildCompleteCentralNodes(
  dgpaByCode: Map<string, RawDgpaRow>,
  legislators: RawLegislator[],
): GovOfficialNode[] {
  // 合併三份結構化中央架構與首長／委員名錄（依 id 去重）
  const combinedBase = [
    ...TW_CENTRAL_GOV_DATA,
    ...EXECUTIVE_AND_PRESIDENTIAL_EXTENDED_NODES,
    ...FIVE_YUAN_EXTENDED_NODES,
  ];

  const seenIds = new Set<string>();
  const nodes: GovOfficialNode[] = [];
  const nodeById = new Map<string, GovOfficialNode>();

  for (const raw of combinedBase) {
    if (seenIds.has(raw.id)) continue;
    seenIds.add(raw.id);

    const cloned: GovOfficialNode = {
      ...raw,
      education: [...raw.education],
      experience: [...raw.experience],
    };

    // 以人事總處官方機關代碼檔校對並補齊地址/電話備註（不覆蓋人名）
    if (cloned.agencyCode && dgpaByCode.has(cloned.agencyCode)) {
      const dgpaRow = dgpaByCode.get(cloned.agencyCode);
      if (dgpaRow?.name && !cloned.agencyName) {
        cloned.agencyName = dgpaRow.name;
      }
    }

    nodes.push(cloned);
    nodeById.set(cloned.id, cloned);
  }

  // 以立法院開放資料補齊正副院長（韓國瑜、江啟臣）的官方大頭照
  const legislatorByName = new Map<string, RawLegislator>();
  for (const leg of legislators) {
    legislatorByName.set(leg.name.trim(), leg);
  }
  const speakerLeg = legislatorByName.get("韓國瑜");
  const speakerNode = nodeById.get("legislative-yuan");
  if (speakerLeg && speakerNode) {
    const pic = normalizeRemotePhotoUrl(speakerLeg.picUrl);
    if (pic) speakerNode.photoUrl = pic;
  }
  const viceSpeakerLeg = legislatorByName.get("江啟臣");
  const viceSpeakerNode = nodeById.get("ly-vice-president");
  if (viceSpeakerLeg && viceSpeakerNode) {
    const pic = normalizeRemotePhotoUrl(viceSpeakerLeg.picUrl);
    if (pic) viceSpeakerNode.photoUrl = pic;
  }

  // 合併立法院第 11 屆全體 113 席立法委員（黨團節點僅使用正式公開黨徽，無黨籍留空維持字首方塊）
  const partyGroupDefs: Array<{
    id: string;
    partyKey: string;
    label: string;
    shortName: string;
    party: string;
  }> = [
    {
      id: "ly-caucus-kmt",
      partyKey: "中國國民黨",
      label: "中國國民黨立法院黨團",
      shortName: "國民黨團",
      party: "中國國民黨",
    },
    {
      id: "ly-caucus-dpp",
      partyKey: "民主進步黨",
      label: "民主進步黨立法院黨團",
      shortName: "民進黨團",
      party: "民主進步黨",
    },
    {
      id: "ly-caucus-tpp",
      partyKey: "台灣民眾黨",
      label: "台灣民眾黨立法院黨團",
      shortName: "民眾黨團",
      party: "台灣民眾黨",
    },
    {
      id: "ly-caucus-ind",
      partyKey: "無黨籍",
      label: "無黨籍及其他立法委員",
      shortName: "無黨籍立委",
      party: "無黨籍",
    },
  ];

  const groupedLegislators = new Map<string, RawLegislator[]>();
  for (const def of partyGroupDefs) {
    groupedLegislators.set(def.id, []);
  }

  for (const leg of legislators) {
    const matched = partyGroupDefs.find((d) => d.partyKey === leg.party);
    const groupId = matched ? matched.id : "ly-caucus-ind";
    groupedLegislators.get(groupId)?.push(leg);
  }

  for (const def of partyGroupDefs) {
    const members = groupedLegislators.get(def.id) ?? [];
    if (members.length === 0) continue;

    nodes.push({
      id: def.id,
      parentId: "legislative-yuan",
      agencyCode: `LY11-${def.id.toUpperCase()}`,
      agencyName: def.label,
      shortName: def.shortName,
      title: `第11屆席次分組（${members.length} 席）`,
      leaderName: `${def.shortName} ${members.length} 席`,
      party: def.party,
      level: 2,
      rankTier: "立法院黨團分組",
      termLabel: "第11屆",
      education: [`立法院第11屆現行席次共 ${members.length} 席`],
      experience: [
        "點擊節點或下方「+」按鈕展開該黨團全體立法委員名單、選區與官方大頭照",
        "資料即時同步自立法院開放資料平台（data.ly.gov.tw）",
      ],
      photoUrl: "",
      officialSourceUrl:
        "https://data.ly.gov.tw/odw/ID9Action.action?term=11&fileType=json",
      category: "立法院",
      dataSource: "data.ly.gov.tw",
      note: `包含 ${members.length} 位第11屆現任立法委員`,
    });

    members
      .sort((a, b) => a.areaName.localeCompare(b.areaName, "zh-Hant"))
      .forEach((leg, idx) => {
        const legId = `ly-11-${def.id.replace("ly-caucus-", "")}-${String(idx + 1).padStart(3, "0")}`;
        const committee = extractLatestCommittee(leg.committee);
        const eduList = splitBioLines(leg.degree);
        const expList = splitBioLines(leg.experience);

        nodes.push({
          id: legId,
          parentId: def.id,
          agencyCode: `LY11-${legId.toUpperCase()}`,
          agencyName: "立法院第11屆立法委員",
          shortName: leg.areaName || "立法委員",
          title: `立法委員（${leg.areaName || "不分區"}）`,
          leaderName: leg.name.trim(),
          party: leg.party || "無黨籍",
          level: 3,
          rankTier: "立法委員",
          termLabel: "第11屆",
          constituency: leg.areaName || "",
          committee,
          education:
            eduList.length > 0 ? eduList : ["詳見立法院官方委員簡介頁面"],
          experience:
            expList.length > 0
              ? expList
              : [
                  `第11屆立法委員（${leg.onboardDate || "2024/02/01"} 到職）`,
                  ...(committee ? [`所屬委員會：${committee}`] : []),
                ],
          photoUrl: normalizeRemotePhotoUrl(leg.picUrl),
          officialSourceUrl: "https://www.ly.gov.tw/Pages/List.aspx?nodeid=109",
          category: "立法委員",
          dataSource: "data.ly.gov.tw",
          note: [
            leg.areaName ? `選區：${leg.areaName}` : "",
            committee ? `委員會：${committee}` : "",
            leg.onboardDate ? `到職日：${leg.onboardDate}` : "",
          ]
            .filter(Boolean)
            .join("｜"),
        });
      });
  }

  return nodes;
}

/**
 * 透過中文維基百科 pageimages 與 Wikimedia Commons API 批次補齊中央首長、考試委員與監察委員官方肖像
 */
async function enrichCentralPortraits(
  nodes: GovOfficialNode[],
): Promise<Map<string, string>> {
  console.log(
    "[4/6] 透過 Wikimedia API 批次補齊總統府、五院、部會首長、署局長、考試委員與監察委員官方肖像...",
  );
  const remotePhotoById = new Map<string, string>();

  const targets = nodes.filter(
    (n) =>
      !GROUP_CONTAINER_IDS.has(n.id) &&
      !n.id.startsWith("ly-11-") &&
      Boolean(n.leaderName),
  );

  // 1. 批次呼叫中文維基百科 pageimages API（每次最多 45 筆）
  const batchSize = 45;
  for (let i = 0; i < targets.length; i += batchSize) {
    const chunk = targets.slice(i, i + batchSize);
    const titleToNodeIds = new Map<string, string[]>();

    for (const node of chunk) {
      const cleanName = node.leaderName.replace(/（.*?）/g, "").trim();
      const queryTitle = WIKI_TITLE_OVERRIDES[node.id] ?? cleanName;
      const list = titleToNodeIds.get(queryTitle) ?? [];
      list.push(node.id);
      titleToNodeIds.set(queryTitle, list);
    }

    const titlesParam = Array.from(titleToNodeIds.keys()).join("|");
    const url =
      `${WIKI_ZH_API}?action=query&titles=${encodeURIComponent(titlesParam)}` +
      "&prop=pageimages&piprop=thumbnail&pithumbsize=400&format=json&redirects=1";

    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { "User-Agent": USER_AGENT },
      });
      if (!res.ok) continue;

      const data = (await res.json()) as {
        query?: {
          normalized?: Array<{ from: string; to: string }>;
          redirects?: Array<{ from: string; to: string }>;
          pages?: Record<
            string,
            { title?: string; thumbnail?: { source?: string } }
          >;
        };
      };

      const normalizedMap = new Map<string, string>();
      for (const n of data.query?.normalized ?? []) {
        normalizedMap.set(n.from, n.to);
      }
      const redirectMap = new Map<string, string>();
      for (const r of data.query?.redirects ?? []) {
        redirectMap.set(r.from, r.to);
      }

      const thumbByFinalTitle = new Map<string, string>();
      for (const page of Object.values(data.query?.pages ?? {})) {
        if (page.title && page.thumbnail?.source) {
          thumbByFinalTitle.set(page.title, page.thumbnail.source);
        }
      }

      for (const [queryTitle, nodeIds] of titleToNodeIds.entries()) {
        const step1 = normalizedMap.get(queryTitle) ?? queryTitle;
        const finalTitle = redirectMap.get(step1) ?? step1;
        const thumbUrl = thumbByFinalTitle.get(finalTitle);
        if (thumbUrl) {
          for (const nodeId of nodeIds) {
            remotePhotoById.set(nodeId, thumbUrl);
          }
        }
      }
    } catch (err) {
      console.warn("  ⚠️ 維基百科批次查詢失敗：", err);
    }

    await sleep(180);
  }

  // 2. 批次呼叫 Wikimedia Commons imageinfo API 補齊精準指定的官方肖像檔案
  const commonsTitles = Object.values(COMMONS_FILE_OVERRIDES);
  if (commonsTitles.length > 0) {
    const url =
      `${COMMONS_API}?action=query&titles=${encodeURIComponent(commonsTitles.join("|"))}` +
      "&prop=imageinfo&iiprop=url|mime&iiurlwidth=400&format=json";
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { "User-Agent": USER_AGENT },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          query?: {
            pages?: Record<
              string,
              {
                title?: string;
                imageinfo?: Array<{
                  thumburl?: string;
                  url?: string;
                  mime?: string;
                }>;
              }
            >;
          };
        };

        const urlByFileTitle = new Map<string, string>();
        for (const page of Object.values(data.query?.pages ?? {})) {
          const info = page.imageinfo?.[0];
          if (
            page.title &&
            info?.mime?.startsWith("image/") &&
            (info.thumburl || info.url)
          ) {
            urlByFileTitle.set(page.title, info.thumburl || info.url || "");
          }
        }

        for (const [nodeId, fileTitle] of Object.entries(
          COMMONS_FILE_OVERRIDES,
        )) {
          const foundUrl = urlByFileTitle.get(fileTitle);
          if (foundUrl) {
            remotePhotoById.set(nodeId, foundUrl);
          }
        }
      }
    } catch (err) {
      console.warn("  ⚠️ Wikimedia Commons 批次查詢失敗：", err);
    }
  }

  console.log(
    `  ✓ 中央首長與委員肖像解析完成：成功匹配 ${remotePhotoById.size} / ${targets.length} 位`,
  );
  return remotePhotoById;
}

function detectImageExtension(
  contentType: string,
  buffer: Buffer,
  fallbackUrl: string,
): string | null {
  if (buffer.length < 256) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return ".jpg";
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return ".png";
  }
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return ".webp";
  }

  const ct = contentType.toLowerCase();
  if (ct.includes("image/jpeg") || ct.includes("image/jpg")) return ".jpg";
  if (ct.includes("image/png")) return ".png";
  if (ct.includes("image/webp")) return ".webp";
  if (fallbackUrl.toLowerCase().includes(".png") && ct.startsWith("image/")) {
    return ".png";
  }
  return null;
}

function findExistingCachedAvatar(
  avatarsDir: string,
  nodeId: string,
): string | null {
  for (const ext of [".jpg", ".png", ".webp"]) {
    const candidate = path.join(avatarsDir, `${nodeId}${ext}`);
    if (fs.existsSync(candidate)) {
      const stat = fs.statSync(candidate);
      if (stat.size > 500) {
        return `/avatars/${nodeId}${ext}`;
      }
    }
  }
  return null;
}

async function downloadSingleAvatar(
  remoteUrl: string,
  avatarsDir: string,
  nodeId: string,
): Promise<string | null> {
  const maxRetries = 3;

  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(remoteUrl, {
        signal: AbortSignal.timeout(18000),
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8",
        },
      });

      if (res.status === 429 || res.status >= 500) {
        await sleep(900 * attempt);
        continue;
      }
      if (!res.ok) return null;

      const contentType = res.headers.get("content-type") ?? "";
      const buffer = Buffer.from(await res.arrayBuffer());
      const ext = detectImageExtension(contentType, buffer, remoteUrl);
      if (!ext) return null;

      const fileName = `${nodeId}${ext}`;
      fs.writeFileSync(path.join(avatarsDir, fileName), buffer);
      return `/avatars/${fileName}`;
    } catch {
      if (attempt < maxRetries) {
        await sleep(600 * attempt);
      }
    }
  }

  return null;
}

function detectEmblemExtension(
  contentType: string,
  buffer: Buffer,
  fallbackUrl: string,
): string | null {
  const ct = contentType.toLowerCase();
  const textHead = buffer.subarray(0, 512).toString("utf8");
  if (
    ct.includes("svg") ||
    textHead.includes("<svg") ||
    textHead.includes("<!DOCTYPE svg")
  ) {
    return ".svg";
  }
  return detectImageExtension(contentType, buffer, fallbackUrl);
}

/**
 * 下載並快取網路上正式公開之政黨黨徽與憲政機關官方標誌至 `public/emblems/`。
 * 未列出或下載失敗之分組節點將維持空字串，前端呈現原生字首方塊。
 */
async function cacheOfficialGroupEmblems(
  nodes: GovOfficialNode[],
  forceRefresh: boolean,
): Promise<number> {
  const emblemsDir = path.resolve(process.cwd(), "public", "emblems");
  fs.mkdirSync(emblemsDir, { recursive: true });

  let synced = 0;

  for (const node of nodes) {
    const remoteUrl = OFFICIAL_GROUP_EMBLEM_URLS[node.id];
    if (!remoteUrl) {
      if (GROUP_CONTAINER_IDS.has(node.id)) {
        node.photoUrl = "";
      }
      continue;
    }

    if (!forceRefresh) {
      let existingPath: string | null = null;
      for (const ext of [".svg", ".png", ".webp", ".jpg"]) {
        const candidate = path.join(emblemsDir, `${node.id}${ext}`);
        if (fs.existsSync(candidate) && fs.statSync(candidate).size > 200) {
          existingPath = `/emblems/${node.id}${ext}`;
          break;
        }
      }
      if (existingPath) {
        node.photoUrl = existingPath;
        synced += 1;
        continue;
      }
    }

    try {
      const res = await fetch(remoteUrl, {
        signal: AbortSignal.timeout(18000),
        headers: { "User-Agent": USER_AGENT },
      });
      if (!res.ok) {
        console.warn(`  ⚠️ 官方徽章下載失敗 (${node.id}): HTTP ${res.status}`);
        node.photoUrl = "";
        continue;
      }

      const contentType = res.headers.get("content-type") ?? "";
      const buffer = Buffer.from(await res.arrayBuffer());
      const ext = detectEmblemExtension(contentType, buffer, remoteUrl);
      if (!ext) {
        console.warn(`  ⚠️ 官方徽章格式驗證未過 (${node.id}): ${contentType}`);
        node.photoUrl = "";
        continue;
      }

      const fileName = `${node.id}${ext}`;
      fs.writeFileSync(path.join(emblemsDir, fileName), buffer);
      node.photoUrl = `/emblems/${fileName}`;
      synced += 1;
      console.log(`  ✓ 已快取正式官方徽章：${node.id} -> /emblems/${fileName}`);
    } catch (err) {
      console.warn(`  ⚠️ 官方徽章抓取異常 (${node.id}):`, err);
      node.photoUrl = "";
    }

    await sleep(220);
  }

  return synced;
}

async function cacheAllAvatarsLocally(
  nodes: GovOfficialNode[],
  forceRefresh: boolean,
): Promise<{ cachedCount: number; downloadedCount: number; failedCount: number }> {
  const avatarsDir = path.resolve(process.cwd(), "public", "avatars");
  fs.mkdirSync(avatarsDir, { recursive: true });

  // 先自動掛載已存在於 public/avatars/ 之人工／官方修正正面獨照（如核安會陳明真、人權會／監察委員 9 位）
  if (!forceRefresh) {
    for (const node of nodes) {
      if (GROUP_CONTAINER_IDS.has(node.id) || node.photoUrl.startsWith("/emblems/")) {
        continue;
      }
      const existing = findExistingCachedAvatar(avatarsDir, node.id);
      if (existing) {
        node.photoUrl = existing;
      }
    }
  }

  const candidates = nodes.filter(
    (n) => Boolean(n.photoUrl) && !n.photoUrl.startsWith("/emblems/"),
  );

  console.log(
    `[5/6] 同步並快取人物大頭照至 public/avatars/（共 ${candidates.length} 筆，強制更新=${forceRefresh}）...`,
  );

  let cachedCount = 0;
  let downloadedCount = 0;
  let failedCount = 0;

  const queue = [...candidates];
  const concurrency = 3;

  async function worker() {
    while (queue.length > 0) {
      const node = queue.shift();
      if (!node) break;

      if (!forceRefresh) {
        const existing = findExistingCachedAvatar(avatarsDir, node.id);
        if (existing) {
          node.photoUrl = existing;
          cachedCount += 1;
          continue;
        }
      }

      const remoteUrl = node.photoUrl;
      if (!remoteUrl.startsWith("http")) continue;

      const localPath = await downloadSingleAvatar(
        remoteUrl,
        avatarsDir,
        node.id,
      );
      if (localPath) {
        node.photoUrl = localPath;
        downloadedCount += 1;
      } else {
        node.photoUrl = "";
        failedCount += 1;
      }

      if (remoteUrl.includes("wikimedia.org")) {
        await sleep(250);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  console.log(
    `  ✓ 頭像同步完成：新下載 ${downloadedCount} 張、沿用快取 ${cachedCount} 張、下載失敗降級 ${failedCount} 張`,
  );
  return { cachedCount, downloadedCount, failedCount };
}

async function syncToSupabase(nodes: GovOfficialNode[]): Promise<void> {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!rawUrl || !anonKey) {
    console.log("  ℹ️ 未設定 Supabase 環境變數，略過資料庫同步。");
    return;
  }

  const supabaseUrl = normalizeSupabaseUrl(rawUrl);
  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  console.log(`[6/6] 同步 ${nodes.length} 筆完整資料至 Supabase (${supabaseUrl})...`);

  const probe = await supabase.from("agencies").select("id").limit(1);
  if (probe.error) {
    console.warn(
      `  ⚠️ Supabase 資料表尚未就緒 (${probe.error.code ?? "ERR"}: ${probe.error.message})`,
    );
    return;
  }

  const nowIso = new Date().toISOString();
  const validPositionIds = new Set(nodes.map((n) => n.id));
  const validAgencyIds = new Set(nodes.map((n) => `agency-${n.id}`));
  const validPersonIds = new Set(nodes.map((n) => `person-${n.id}`));
  const validTermIds = new Set(nodes.map((n) => `term-${n.id}`));

  const agenciesPayload = nodes.map((n, index) => ({
    id: `agency-${n.id}`,
    parent_id: n.parentId ? `agency-${n.parentId}` : null,
    gov_code: n.agencyCode || `CODE-${n.id}`,
    name: n.agencyName,
    short_name: n.shortName || n.agencyName,
    level: n.level,
    category: n.category,
    official_url: n.officialSourceUrl,
    sort_order: index,
    is_active: true,
  }));

  const positionsPayload = nodes.map((n, index) => ({
    id: n.id,
    agency_id: `agency-${n.id}`,
    parent_position_id: n.parentId || null,
    title: n.title,
    rank_tier: n.rankTier || "首長",
    level: n.level,
    is_head: !n.title.includes("副") && !n.title.includes("次長"),
    constituency: n.constituency || null,
    committee: n.committee || null,
    sort_order: index,
  }));

  const peoplePayload = nodes.map((n) => ({
    id: `person-${n.id}`,
    name: n.leaderName,
    party: n.party,
    photo_url: n.photoUrl,
    education: n.education,
    experience: n.experience,
    bio_note: n.note || null,
  }));

  const termsPayload = nodes.map((n) => {
    const isExpired =
      n.title.includes("屆滿") || (n.termLabel ?? "").includes("屆滿");
    const isActing = n.title.includes("代理") || n.title.includes("兼代");
    const status = isExpired ? "任期屆滿" : isActing ? "代理" : "現任";

    return {
      id: `term-${n.id}`,
      position_id: n.id,
      person_id: `person-${n.id}`,
      term_label: n.termLabel || "現任",
      is_current: true,
      status,
      official_source_url: n.officialSourceUrl,
      data_source: n.dataSource || "official_api",
      synced_at: nowIso,
    };
  });

  // 先清理過時的無名佔位紀錄（例如舊版 dgpa-* 佔位節點），避免殘留於資料庫或 gov_code 衝突
  async function pruneStaleRows(table: string, keepIds: Set<string>) {
    const { data: existingRows, error } = await supabase
      .from(table)
      .select("id")
      .limit(2000);
    if (error || !existingRows) return 0;

    const staleIds = existingRows
      .map((r: { id: string }) => r.id)
      .filter(
        (id: string) =>
          !keepIds.has(id) &&
          !id.includes("local-"),
      );

    if (staleIds.length === 0) return 0;

    for (let i = 0; i < staleIds.length; i += 100) {
      const slice = staleIds.slice(i, i + 100);
      const { error: delErr } = await supabase
        .from(table)
        .delete()
        .in("id", slice);
      if (delErr) {
        console.warn(`  ⚠️ 清理 ${table} 過時資料時發生警告：${delErr.message}`);
      }
    }
    return staleIds.length;
  }

  // 依外鍵反向順序清理過時紀錄：terms -> positions -> people -> agencies
  const prunedTerms = await pruneStaleRows("terms", validTermIds);
  const prunedPositions = await pruneStaleRows("positions", validPositionIds);
  const prunedPeople = await pruneStaleRows("people", validPersonIds);
  const prunedAgencies = await pruneStaleRows("agencies", validAgencyIds);
  if (prunedAgencies + prunedPositions + prunedPeople + prunedTerms > 0) {
    console.log(
      `  ✓ 已清除舊版過時／無名佔位紀錄：agencies(${prunedAgencies}), positions(${prunedPositions}), people(${prunedPeople}), terms(${prunedTerms})`,
    );
  }

  async function upsertInBatches(
    table: string,
    rows: Record<string, unknown>[],
  ) {
    const batchSize = 100;
    for (let i = 0; i < rows.length; i += batchSize) {
      const slice = rows.slice(i, i + batchSize);
      const { error } = await supabase
        .from(table)
        .upsert(slice, { onConflict: "id" });
      if (error) {
        throw new Error(`Upsert ${table} 失敗：${error.message}`);
      }
    }
    console.log(`  ✓ ${table} 已同步 ${rows.length} 筆`);
  }

  const sortedAgencies = [...agenciesPayload].sort((a, b) => a.level - b.level);
  const sortedPositions = [...positionsPayload].sort((a, b) => a.level - b.level);

  await upsertInBatches("agencies", sortedAgencies);
  await upsertInBatches("positions", sortedPositions);
  await upsertInBatches("people", peoplePayload);
  await upsertInBatches("terms", termsPayload);
  console.log("  🎉 Supabase 四張資料表同步完成！");
}

function printAuditChecklist(nodes: GovOfficialNode[]): {
  missingNameNodes: GovOfficialNode[];
  missingPhotoNodes: GovOfficialNode[];
} {
  const personNodes = nodes.filter((n) => !GROUP_CONTAINER_IDS.has(n.id));
  const missingNameNodes = personNodes.filter(
    (n) =>
      !n.leaderName.trim() ||
      n.leaderName.trim() === n.agencyName.trim() ||
      n.leaderName.trim() === (n.shortName ?? "").trim(),
  );
  const missingPhotoNodes = personNodes.filter(
    (n) => !n.photoUrl || !n.photoUrl.startsWith("/avatars/"),
  );

  const byCat: Record<string, number> = {};
  for (const n of nodes) {
    byCat[n.category] = (byCat[n.category] ?? 0) + 1;
  }

  // 依憲政體系（總統府＋五院）統計總節點數與實名人數
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const yuanStats: Record<string, { nodes: number; persons: number; photos: number }> = {
    總統府與國安會: { nodes: 0, persons: 0, photos: 0 },
    行政院暨部會署局: { nodes: 0, persons: 0, photos: 0 },
    立法院暨113席立委: { nodes: 0, persons: 0, photos: 0 },
    司法院暨大法官: { nodes: 0, persons: 0, photos: 0 },
    考試院暨考試委員: { nodes: 0, persons: 0, photos: 0 },
    監察院暨審計部監委: { nodes: 0, persons: 0, photos: 0 },
  };
  const resolveYuanBucket = (node: GovOfficialNode): string => {
    let curr: GovOfficialNode | undefined = node;
    const seen = new Set<string>();
    while (curr && !seen.has(curr.id)) {
      seen.add(curr.id);
      if (curr.id === "executive-yuan") return "行政院暨部會署局";
      if (curr.id === "legislative-yuan") return "立法院暨113席立委";
      if (curr.id === "judicial-yuan") return "司法院暨大法官";
      if (curr.id === "examination-yuan") return "考試院暨考試委員";
      if (curr.id === "control-yuan") return "監察院暨審計部監委";
      curr = curr.parentId ? byId.get(curr.parentId) : undefined;
    }
    return "總統府與國安會";
  };

  for (const n of nodes) {
    const bucket = yuanStats[resolveYuanBucket(n)];
    bucket.nodes += 1;
    if (!GROUP_CONTAINER_IDS.has(n.id)) {
      bucket.persons += 1;
      if (n.photoUrl.startsWith("/avatars/")) bucket.photos += 1;
    }
  }

  console.log("\n============================================================");
  console.log("  中央政府架構與人員名單精修 — 稽核與各院人數統計報告");
  console.log("============================================================");
  console.log(`  中央層級總節點數：${nodes.length} 筆`);
  console.log(
    `    ├─ 實名人物節點（首長／大法官／考委／監委／立委）：${personNodes.length} 筆`,
  );
  console.log(
    `    └─ 分組容器節點（立院四黨團／大法官／考試委員／監察委員）：${nodes.length - personNodes.length} 筆`,
  );
  console.log("  各院節點與實名人數統計：");
  for (const [label, st] of Object.entries(yuanStats)) {
    console.log(
      `    - ${label}：共 ${st.nodes} 節點（實名 ${st.persons} 人｜真實大頭照 ${st.photos} 張）`,
    );
  }
  console.log("  各分類節點分布：", JSON.stringify(byCat));
  console.log(
    `  缺少首長姓名（或與機關名稱重複）的中央節點：${missingNameNodes.length} 筆`,
  );
  if (missingNameNodes.length > 0) {
    for (const n of missingNameNodes) {
      console.log(`    - [${n.id}] ${n.agencyName} (${n.title})`);
    }
  }
  console.log(
    `  仍有缺少真實大頭照的人物節點：${missingPhotoNodes.length} / ${personNodes.length} 筆（其餘 ${personNodes.length - missingPhotoNodes.length} 筆皆已本地快取防破圖）`,
  );
  if (missingPhotoNodes.length > 0) {
    console.log("  缺少照片清單（前端自動降級呈現姓名徽章）：");
    for (const n of missingPhotoNodes) {
      console.log(
        `    - [${n.category}] ${n.agencyName} ${n.title}：${n.leaderName}`,
      );
    }
  }
  console.log("============================================================\n");

  return { missingNameNodes, missingPhotoNodes };
}

async function main(): Promise<void> {
  loadEnvLocal();
  const forceRefresh = process.argv.includes("--refresh");

  const [{ csvUrl, byCode }, legislators] = await Promise.all([
    fetchDgpaAgencies(),
    fetchLegislatorsTerm11(),
  ]);

  const nodes = buildCompleteCentralNodes(byCode, legislators);

  // 下載並快取網路上正式公開之政黨與機關官方徽章至 public/emblems/
  const officialEmblemCount = await cacheOfficialGroupEmblems(
    nodes,
    forceRefresh,
  );
  console.log(
    `  ✓ 官方公開徽章同步完成：共 ${officialEmblemCount} 組（其餘分組維持字首方塊）`,
  );

  // 補齊所有中央首長、大法官、考試委員與監察委員的 Wikimedia 官方肖像
  const wikiPortraits = await enrichCentralPortraits(nodes);
  for (const node of nodes) {
    if (!node.photoUrl && wikiPortraits.has(node.id)) {
      node.photoUrl = wikiPortraits.get(node.id) ?? "";
    }
  }

  // 下載並本地快取至 public/avatars/
  await cacheAllAvatarsLocally(nodes, forceRefresh);

  // 確保樹狀結構零孤兒節點
  const idSet = new Set(nodes.map((n) => n.id));
  const orphans = nodes.filter((n) => n.parentId && !idSet.has(n.parentId));
  if (orphans.length > 0) {
    throw new Error(
      `發現孤兒節點：${orphans.map((o) => `${o.id}->${o.parentId}`).join(", ")}`,
    );
  }

  const { missingNameNodes, missingPhotoNodes } = printAuditChecklist(nodes);

  const withLocalAvatars = nodes.filter((n) =>
    n.photoUrl.startsWith("/avatars/"),
  ).length;
  const withPartyEmblems = nodes.filter((n) =>
    n.photoUrl.startsWith("/emblems/"),
  ).length;

  const snapshot: SnapshotFile = {
    syncedAt: new Date().toISOString(),
    sources: {
      dgpaDatasetApi: DGPA_DATASET_API,
      dgpaCsvUrl: csvUrl,
      lyApi: LY_TERM11_API,
      wikimediaApi: WIKI_ZH_API,
    },
    stats: {
      totalNodes: nodes.length,
      personNodes: nodes.length - GROUP_CONTAINER_IDS.size,
      groupNodes: GROUP_CONTAINER_IDS.size,
      activeLegislators: legislators.length,
      examMembers: nodes.filter((n) => n.parentId === "exam-committee-14")
        .length,
      controlMembers: nodes.filter((n) => n.parentId === "cy-committee-6")
        .length,
      withLocalAvatars,
      withPartyEmblems,
      missingLeaderNameCount: missingNameNodes.length,
      missingPhotoCount: missingPhotoNodes.length,
    },
    nodes,
  };

  const outPath = path.resolve(
    process.cwd(),
    "src/data/gov-org-snapshot.json",
  );
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), "utf8");
  console.log(`✓ 已更新完整官方資料快照：${outPath}`);

  await syncToSupabase(nodes);
}

main().catch((err) => {
  console.error("資料抓取腳本執行失敗：", err);
  process.exitCode = 1;
});
