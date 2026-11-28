/**
 * Phase 4A 第二棒：其餘 16 縣市共 210 個鄉鎮市區公所與現任首長官方資料／人像抓取腳本
 *
 * - 涵蓋範圍（合計 210 個，與第一棒六都 158 區合計達全臺 368 鄉鎮市區）：
 *   * 3 省轄市（12 區・官派區長）：基隆市 7、新竹市 3、嘉義市 2
 *   * 13 縣（198 鄉鎮市・民選鄉長／鎮長／縣轄市長，含 24 個法定山地原住民鄉）：
 *     新竹縣 13、苗栗縣 18、彰化縣 26、南投縣 13、雲林縣 20、嘉義縣 18、屏東縣 33、
 *     宜蘭縣 12、花蓮縣 13、臺東縣 16、澎湖縣 6、金門縣 6、連江縣 4
 * - 主資料源：內政部民政司「地方公職人員資訊專區」
 *   - TYP=KND0006（全臺 13 縣鄉鎮市長：實名、職稱、政黨、學歷、簡歷、辦公地址電話與官方正面肖像）
 *   - TYP=KND0010（省轄市區長：基隆、新竹市、嘉義市 12 區官派區長實名、學經歷、聯絡資訊與官方正面肖像）
 * - 輸出至 scripts/.cache/townships-counties.json，由 scripts/fetch-local-gov.ts 透過 loadTownshipsCache() 自動匯入
 * - 絕不自創 SVG，無照片者留空由前端降級呈現字首方塊
 */

import fs from "node:fs";
import path from "node:path";

const MOI_BASE = "https://www.moi.gov.tw";
const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7",
};

export interface ScrapedCountyTownshipRecord {
  citySlug: string;
  cityName: string;
  districtSlug: string;
  districtName: string;
  officeName: string;
  officeUrl: string;
  address?: string;
  phone?: string;
  isIndigenous: boolean;
  chiefName: string;
  chiefTitle: string;
  party: string;
  education: string[];
  experience: string[];
  remotePhotoUrl: string;
  officialSourceUrl: string;
  note?: string;
}

const TARGET_16_CITIES: Array<{
  slug: string;
  name: string;
  tier: "市" | "縣";
  expectedCount: number;
  govUrl: string;
}> = [
  // 3 省轄市（12 區・官派區長）
  { slug: "keelung", name: "基隆市", tier: "市", expectedCount: 7, govUrl: "https://www.klcg.gov.tw/" },
  { slug: "hsinchu-city", name: "新竹市", tier: "市", expectedCount: 3, govUrl: "https://www.hccg.gov.tw/" },
  { slug: "chiayi-city", name: "嘉義市", tier: "市", expectedCount: 2, govUrl: "https://www.chiayi.gov.tw/" },
  // 13 縣（198 鄉鎮市・民選鄉長／鎮長／市長）
  { slug: "hsinchu-county", name: "新竹縣", tier: "縣", expectedCount: 13, govUrl: "https://www.hsinchu.gov.tw/" },
  { slug: "miaoli", name: "苗栗縣", tier: "縣", expectedCount: 18, govUrl: "https://www.miaoli.gov.tw/" },
  { slug: "changhua", name: "彰化縣", tier: "縣", expectedCount: 26, govUrl: "https://www.chcg.gov.tw/" },
  { slug: "nantou", name: "南投縣", tier: "縣", expectedCount: 13, govUrl: "https://www.nantou.gov.tw/" },
  { slug: "yunlin", name: "雲林縣", tier: "縣", expectedCount: 20, govUrl: "https://www.yunlin.gov.tw/" },
  { slug: "chiayi-county", name: "嘉義縣", tier: "縣", expectedCount: 18, govUrl: "https://www.cyhg.gov.tw/" },
  { slug: "pingtung", name: "屏東縣", tier: "縣", expectedCount: 33, govUrl: "https://www.pthg.gov.tw/" },
  { slug: "yilan", name: "宜蘭縣", tier: "縣", expectedCount: 12, govUrl: "https://www.e-land.gov.tw/" },
  { slug: "hualien", name: "花蓮縣", tier: "縣", expectedCount: 13, govUrl: "https://www.hl.gov.tw/" },
  { slug: "taitung", name: "臺東縣", tier: "縣", expectedCount: 16, govUrl: "https://www.taitung.gov.tw/" },
  { slug: "penghu", name: "澎湖縣", tier: "縣", expectedCount: 6, govUrl: "https://www.penghu.gov.tw/" },
  { slug: "kinmen", name: "金門縣", tier: "縣", expectedCount: 6, govUrl: "https://www.kinmen.gov.tw/" },
  { slug: "lienchiang", name: "連江縣", tier: "縣", expectedCount: 4, govUrl: "https://www.matsu.gov.tw/" },
];

// 全臺 13 縣法定 24 個山地原住民鄉（與六都 6 個山地原住民區合稱 30 個山地原住民鄉區）
const INDIGENOUS_TOWNSHIPS = new Set<string>([
  "新竹縣:尖石鄉",
  "新竹縣:五峰鄉",
  "苗栗縣:泰安鄉",
  "南投縣:信義鄉",
  "南投縣:仁愛鄉",
  "嘉義縣:阿里山鄉",
  "屏東縣:三地門鄉",
  "屏東縣:霧臺鄉",
  "屏東縣:瑪家鄉",
  "屏東縣:泰武鄉",
  "屏東縣:來義鄉",
  "屏東縣:春日鄉",
  "屏東縣:獅子鄉",
  "屏東縣:牡丹鄉",
  "宜蘭縣:大同鄉",
  "宜蘭縣:南澳鄉",
  "花蓮縣:秀林鄉",
  "花蓮縣:萬榮鄉",
  "花蓮縣:卓溪鄉",
  "臺東縣:海端鄉",
  "臺東縣:延平鄉",
  "臺東縣:金峰鄉",
  "臺東縣:達仁鄉",
  "臺東縣:蘭嶼鄉",
]);

// 3 省轄市 12 個區公所官方網站（皆為穩定官方網址）
const PROVINCIAL_CITY_OFFICE_URLS: Record<string, string> = {
  "基隆市:中正區": "https://www.klzz.klcg.gov.tw/",
  "基隆市:七堵區": "https://www.klqd.klcg.gov.tw/",
  "基隆市:暖暖區": "https://www.klnn.klcg.gov.tw/",
  "基隆市:仁愛區": "https://www.klra.klcg.gov.tw/",
  "基隆市:中山區": "https://www.klzs.klcg.gov.tw/",
  "基隆市:安樂區": "https://www.klal.klcg.gov.tw/",
  "基隆市:信義區": "https://www.klxy.klcg.gov.tw/",
  "新竹市:東區": "https://dep-e-district.hccg.gov.tw/",
  "新竹市:北區": "https://dep-n-district.hccg.gov.tw/",
  "新竹市:香山區": "https://dep-s-district.hccg.gov.tw/",
  "嘉義市:東區": "https://east.chiayi.gov.tw/",
  "嘉義市:西區": "https://west.chiayi.gov.tw/",
};

function decodeEntities(raw: string): string {
  return raw
    .replace(/\uFEFF/g, "")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&apos;/gi, "'");
}

function stripTags(html: string): string {
  return decodeEntities(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t\r\u3000]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function splitBioEntries(raw: string): string[] {
  return raw
    .split(/\r?\n|；|;/)
    .map((s) =>
      s
        .replace(/^[\d一二三四五六七八九十]+[.、)）\s]+/, "")
        .replace(/^[•・\-–—\s]+/, "")
        .trim(),
    )
    .filter((s) => s.length >= 2 && s.length <= 120)
    .slice(0, 8);
}

function normalizeParty(raw: string): string {
  const s = raw.replace(/\s+/g, "").trim();
  if (!s || s === "無" || s === "無黨籍" || s === "無黨" || s === "官派") return "無黨籍";
  if (s.includes("國民黨")) return "中國國民黨";
  if (s.includes("民進黨") || s.includes("民主進步黨")) return "民主進步黨";
  if (s.includes("民眾黨")) return "台灣民眾黨";
  if (s.includes("時代力量")) return "時代力量";
  if (s.includes("親民黨")) return "親民黨";
  if (s.includes("無黨團結")) return "無黨團結聯盟";
  return s;
}

function makeStableSlug(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `tw-${(hash >>> 0).toString(36)}`;
}

interface RawMoiTownshipChief {
  parentIdKey: string;
  citySlug: string;
  cityName: string;
  cityTier: "市" | "縣";
  districtName: string;
  officeName: string;
  chiefName: string;
  chiefTitle: string;
  party: string;
  remotePhotoUrl: string;
  detailUrl: string;
}

const CITY_BY_NAME = new Map(TARGET_16_CITIES.map((c) => [c.name, c]));

function parseMoiTownshipList(html: string): RawMoiTownshipChief[] {
  const blocks = html.split('<div class="block">').slice(1);
  const results: RawMoiTownshipChief[] = [];

  for (const block of blocks) {
    const nameMatch = block.match(/<div class="caption">\s*<span>([^<]*)<\/span>/i);
    const locateMatch = block.match(/<div class="locate">\s*<span>([^<]*)<\/span>/i);
    const groupMatch = block.match(/<div class="group">\s*<span>([^<]*)<\/span>/i);
    const imgMatch = block.match(/<div class="img">[\s\S]*?<img[^>]+src="([^"]+)"/i);
    const linkMatch = block.match(/<a[^>]+href="([^"]*LocalOfficial_Content\.aspx[^"]*)"/i);
    const posBlock = block.match(/<div class="position">([\s\S]*?)<\/div>/i)?.[1] ?? "";
    const posSpans = [...posBlock.matchAll(/<span>([^<]*)<\/span>/gi)].map((m) =>
      decodeEntities(m[1]).replaceAll("台", "臺").trim(),
    );

    const chiefName = decodeEntities(nameMatch?.[1] ?? "").replace(/\s+/g, "");
    const rawLocate = decodeEntities(locateMatch?.[1] ?? "").replaceAll("台", "臺").trim();
    const agency = posSpans[0] ?? "";
    const rawTitle = posSpans[1] ?? "";
    if (!chiefName || !rawLocate) continue;

    // 僅收錄 16 縣市（排除六都，六都已於第一棒完成）
    const combined = `${rawLocate} ${agency}`;
    let matchedCity: (typeof TARGET_16_CITIES)[number] | undefined;
    for (const c of TARGET_16_CITIES) {
      if (combined.includes(c.name)) {
        matchedCity = c;
        break;
      }
    }
    if (!matchedCity) continue;

    // 拆解鄉／鎮／縣轄市／區名稱（去除前置縣市名與尾端「區公所／公所」）
    // 若清單頁 agency 留空（MOI 偶有 11 筆清單未填機關名），先保留留待詳情頁之「辦公地址／服務機關」自動補解！
    const stripped = agency
      .replace(matchedCity.name, "")
      .replace(/區?公所$/, "")
      .trim();
    let districtName = stripped;
    if (matchedCity.tier === "市" && districtName && !districtName.endsWith("區")) {
      districtName = `${districtName}區`;
    }
    if (districtName && !/(鄉|鎮|市|區)$/.test(districtName)) {
      districtName = "";
    }

    // 標準化職稱
    let chiefTitle = rawTitle;
    if (!chiefTitle) {
      if (districtName.endsWith("鄉")) chiefTitle = "鄉長";
      else if (districtName.endsWith("鎮")) chiefTitle = "鎮長";
      else if (districtName.endsWith("市")) chiefTitle = "市長";
      else chiefTitle = "區長";
    }

    const party =
      matchedCity.tier === "市"
        ? "無黨籍"
        : normalizeParty(decodeEntities(groupMatch?.[1] ?? "無"));

    let remotePhotoUrl = (imgMatch?.[1] ?? "").trim();
    if (remotePhotoUrl.startsWith("/")) {
      remotePhotoUrl = `${MOI_BASE}${remotePhotoUrl}`;
    }
    remotePhotoUrl = remotePhotoUrl.replace(/^http:\/\//i, "https://");
    if (/nopic|no_pic|default_photo|blank/i.test(remotePhotoUrl)) {
      remotePhotoUrl = "";
    }

    const rawLink = decodeEntities(linkMatch?.[1] ?? "");
    const detailUrl = rawLink
      ? rawLink.startsWith("http")
        ? rawLink
        : `${MOI_BASE}${rawLink.startsWith("/") ? "" : "/"}${rawLink}`
      : `${MOI_BASE}/LocalOfficial.aspx`;

    const parentIdKey =
      detailUrl.match(/_PARENT_ID=([A-Za-z0-9_-]+)/i)?.[1] ??
      `tw-${matchedCity.slug}-${districtName}-${chiefName}`;

    results.push({
      parentIdKey,
      citySlug: matchedCity.slug,
      cityName: matchedCity.name,
      cityTier: matchedCity.tier,
      districtName,
      officeName: agency || `${matchedCity.name}${districtName}公所`,
      chiefName,
      chiefTitle,
      party,
      remotePhotoUrl,
      detailUrl,
    });
  }

  return results;
}

interface MoiDetailRecord {
  electionLabel: string;
  agencyFromDetail: string;
  education: string[];
  experience: string[];
  address: string;
  phone: string;
}

function parseMoiDetailHtml(html: string): MoiDetailRecord {
  const sections = html.split('<div class="essay">').slice(1);
  const byCaption = new Map<string, string>();
  for (const sec of sections) {
    const cap = stripTags(sec.match(/<div class="caption">([\s\S]*?)<\/div>/i)?.[1] ?? "");
    const body = stripTags(sec.match(/<div class="p">([\s\S]*?)<\/div>/i)?.[1] ?? "");
    if (cap && body) byCaption.set(cap, body);
  }
  const agencyFromDetail =
    byCaption.get("服務機關") ??
    byCaption.get("機關名稱") ??
    byCaption.get("選舉區") ??
    "";
  return {
    electionLabel: byCaption.get("選舉年度") ?? byCaption.get("選舉別") ?? "",
    agencyFromDetail: agencyFromDetail.replaceAll("台", "臺").trim(),
    education: splitBioEntries(byCaption.get("學歷") ?? ""),
    experience: splitBioEntries(byCaption.get("簡歷") ?? byCaption.get("經歷") ?? ""),
    address: (byCaption.get("辦公地址") ?? "").replaceAll("台", "臺").trim(),
    phone: byCaption.get("聯絡電話(辦公)") ?? byCaption.get("聯絡電話") ?? "",
  };
}

function inferDistrictNameFromDetail(
  cityName: string,
  detail: MoiDetailRecord | undefined,
): string {
  if (!detail) return "";
  const candidates = [
    detail.agencyFromDetail,
    detail.address,
    ...detail.experience,
  ];
  for (const text of candidates) {
    if (!text) continue;
    // 1. 優先找「縣市名 + XX鄉/鎮/市/區」
    const m1 = text.match(
      new RegExp(`${cityName}([\\u4e00-\\u9fa5]{1,3}(?:鄉|鎮|市|區))`),
    );
    if (m1) return m1[1];
    // 2. 其次找「XX鄉/鎮/市/區公所」
    const m2 = text.match(/([\u4e00-\u9fa5]{2,3}(?:鄉|鎮|市|區))公所/);
    if (m2) return m2[1];
    // 3. 辦公地址開頭省略縣市名時（例如「646古坑鄉中山路...」「541中寮鄉永平村...」「267大同鄉朝陽巷...」）
    const m3 = text.match(/(?:^\d{3,6}\s*|^[（(]\d{3,6}[）)]\s*)([\u4e00-\u9fa5]{2,3}(?:鄉|鎮|市))/);
    if (m3) return m3[1];
    // 4. 經歷提及「第XX屆XX鄉長／鎮長／市長」
    const m4 = text.match(/([\u4e00-\u9fa5]{2,3}(?:鄉|鎮|市))(?:第\d+屆)?(?:鄉|鎮|市)長/);
    if (m4) return m4[1];
  }
  return "";
}

/**
 * 比較同一鄉鎮出現兩筆 MOI 紀錄時（例如補選／代理異動），保留最新任期紀錄
 */
function pickMoreRecentChief(
  a: RawMoiTownshipChief,
  b: RawMoiTownshipChief,
): RawMoiTownshipChief {
  const numA = Number(a.parentIdKey.match(/\d{5}/)?.[0] ?? 0);
  const numB = Number(b.parentIdKey.match(/\d{5}/)?.[0] ?? 0);
  if (numA !== numB) return numB > numA ? b : a;
  // 若同年度，優先非代理；其次有大頭照者
  const aProxy = a.chiefTitle.includes("代理") ? 1 : 0;
  const bProxy = b.chiefTitle.includes("代理") ? 1 : 0;
  if (aProxy !== bProxy) return aProxy < bProxy ? a : b;
  if (Boolean(b.remotePhotoUrl) !== Boolean(a.remotePhotoUrl)) {
    return b.remotePhotoUrl ? b : a;
  }
  return b;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const i = cursor;
      cursor += 1;
      results[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function main() {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  console.log("🚀 開始執行 Phase 4A 第二棒：其餘 16 縣市 210 個鄉鎮市區公所與現任首長抓取...\n");

  console.log("  [1/3] 串接內政部民政司「地方公職人員資訊專區」（KND0006 鄉鎮市長 ＋ KND0010 省轄市區長）...");
  const [k6Html, k10Html] = await Promise.all([
    fetch(`${MOI_BASE}/LocalOfficial.aspx?n=580&TYP=KND0006&PageSize=300`, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(20000),
    }).then((r) => r.text()),
    fetch(`${MOI_BASE}/LocalOfficial.aspx?n=582&TYP=KND0010&PageSize=200`, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(20000),
    }).then((r) => r.text()),
  ]);

  const rawAll = [
    ...parseMoiTownshipList(k6Html),
    ...parseMoiTownshipList(k10Html),
  ];

  // 先載入／併發抓取所有 211 筆內政部詳情頁（附本地快取＋溫和併發 4＋重試 4 次，確保 100% 詳情頁命中）
  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const detailCachePath = path.join(cacheDir, "moi-townships-details-cache.json");
  const detailCacheObj: Record<string, MoiDetailRecord> = {};
  if (fs.existsSync(detailCachePath)) {
    try {
      Object.assign(
        detailCacheObj,
        JSON.parse(fs.readFileSync(detailCachePath, "utf8")) as Record<string, MoiDetailRecord>,
      );
    } catch {
      // ignore
    }
  }
  const detailByParentId = new Map<string, MoiDetailRecord>(Object.entries(detailCacheObj));
  const toFetchDetails = rawAll.filter((item) => !detailByParentId.has(item.parentIdKey));
  console.log(
    `  [2/3] 抓取內政部官方詳情頁（需新抓 ${toFetchDetails.length} 筆、已有快取 ${detailByParentId.size} 筆）...`,
  );
  await mapWithConcurrency(toFetchDetails, 4, async (item) => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const res = await fetch(item.detailUrl, {
          headers: BROWSER_HEADERS,
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const html = await res.text();
          const rec = parseMoiDetailHtml(html);
          detailByParentId.set(item.parentIdKey, rec);
          detailCacheObj[item.parentIdKey] = rec;
          return;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  });
  fs.writeFileSync(detailCachePath, JSON.stringify(detailCacheObj, null, 2), "utf8");
  console.log(`    ✓ 完成 ${detailByParentId.size}/${rawAll.length} 筆官方學經歷與聯絡詳情`);

  // 對清單頁未填機關名之紀錄，從詳情頁自動補解鄉鎮名與公所名（若仍有極少數詳情頁完全未書寫鄉鎮名則列出檢視）
  for (const item of rawAll) {
    if (!item.districtName) {
      const detail = detailByParentId.get(item.parentIdKey);
      const inferred = inferDistrictNameFromDetail(item.cityName, detail);
      if (inferred) {
        item.districtName = inferred;
        item.officeName = `${item.cityName}${inferred}公所`;
        if (!item.chiefTitle) {
          item.chiefTitle = inferred.endsWith("鄉")
            ? "鄉長"
            : inferred.endsWith("鎮")
              ? "鎮長"
              : inferred.endsWith("市")
                ? "市長"
                : "區長";
        }
      } else {
        console.log(
          `    ⚠ 待確認轄區名：${item.cityName} ${item.chiefName} (${item.parentIdKey}) addr="${detail?.address ?? ""}"`,
        );
      }
    }
  }

  // 去重（處理同鄉鎮同時有原任與補選／代理紀錄者，依最新年度與狀態取現任）
  const dedupByKey = new Map<string, RawMoiTownshipChief>();
  for (const item of rawAll) {
    if (!item.districtName) continue;
    const key = `${item.cityName}:${item.districtName}`;
    const prev = dedupByKey.get(key);
    if (!prev) {
      dedupByKey.set(key, item);
    } else {
      const winner = pickMoreRecentChief(prev, item);
      console.log(
        `    ℹ 偵測同轄區異動紀錄 ${key}：${prev.chiefName}(${prev.chiefTitle},${prev.parentIdKey}) vs ${item.chiefName}(${item.chiefTitle},${item.parentIdKey}) -> 採用現任 ${winner.chiefName}`,
      );
      dedupByKey.set(key, winner);
    }
  }

  const dedupList = [...dedupByKey.values()];
  console.log(`    ✓ 內政部即時取得 16 縣市現任鄉鎮市區長共 ${dedupList.length} 位（目標 210 位）`);

  // 依 16 縣市順序組裝標準紀錄
  const cityOrder = new Map(TARGET_16_CITIES.map((c, idx) => [c.slug, idx]));
  dedupList.sort((a, b) => {
    const ca = cityOrder.get(a.citySlug) ?? 99;
    const cb = cityOrder.get(b.citySlug) ?? 99;
    if (ca !== cb) return ca - cb;
    return a.districtName.localeCompare(b.districtName, "zh-Hant");
  });

  const records: ScrapedCountyTownshipRecord[] = dedupList.map((item) => {
    const key = `${item.cityName}:${item.districtName}`;
    const detail = detailByParentId.get(item.parentIdKey);
    const isIndigenous = INDIGENOUS_TOWNSHIPS.has(key);
    const cityMeta = CITY_BY_NAME.get(item.cityName);
    const officeUrl =
      PROVINCIAL_CITY_OFFICE_URLS[key] || item.detailUrl || cityMeta?.govUrl || "";

    const roleNote =
      item.cityTier === "市"
        ? "省轄市官派區長（由市長依法任免）"
        : isIndigenous
          ? `山地原住民鄉民選${item.chiefTitle}`
          : `縣轄鄉鎮市民選${item.chiefTitle}`;

    const noteParts = [
      roleNote,
      detail?.phone ? `辦公電話：${detail.phone}` : "",
      detail?.address ? `公所地址：${detail.address}` : "",
    ].filter(Boolean);

    return {
      citySlug: item.citySlug,
      cityName: item.cityName,
      districtSlug: makeStableSlug(`${item.citySlug}-${item.districtName}`),
      districtName: item.districtName,
      officeName: item.officeName,
      officeUrl,
      address: detail?.address || undefined,
      phone: detail?.phone || undefined,
      isIndigenous,
      chiefName: item.chiefName,
      chiefTitle: item.chiefTitle,
      party: item.party,
      education: detail?.education ?? [],
      experience: detail?.experience ?? [],
      remotePhotoUrl: item.remotePhotoUrl,
      officialSourceUrl: item.detailUrl,
      note: noteParts.join("｜"),
    };
  });

  const outPath = path.join(cacheDir, "townships-counties.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        scrapedAt: new Date().toISOString(),
        phase: "phase4a-16-counties-210-townships",
        districts: records,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("\n  [3/3] 16 縣市 210 個鄉鎮市區抓取統計：");
  let totOffices = 0;
  let totChiefs = 0;
  let totPhotos = 0;
  for (const city of TARGET_16_CITIES) {
    const rows = records.filter((r) => r.citySlug === city.slug);
    const named = rows.filter((r) => Boolean(r.chiefName));
    const photos = rows.filter((r) => Boolean(r.remotePhotoUrl));
    totOffices += rows.length;
    totChiefs += named.length;
    totPhotos += photos.length;
    console.log(
      `    - ${city.name} (${city.slug.padEnd(14)})：公所 ${rows.length}/${city.expectedCount}、首長實名 ${named.length}、人像 URL ${photos.length}`,
    );
  }
  console.log(
    `\n  ✅ 總計：${totOffices} 公所、${totChiefs} 位實名首長、${totPhotos} 筆官方人像 URL -> ${outPath}`,
  );
}

main().catch((err) => {
  console.error("❌ 16 縣市鄉鎮市區抓取失敗：", err);
  process.exit(1);
});
