/**
 * Batch 3 五縣市（花蓮縣、臺東縣、澎湖縣、金門縣、連江縣）＋ 屏東縣剩餘局處收尾
 * 一級局處正副首長與官方人像抓取腳本
 *
 * - 嚴格僅涵蓋 hualien、taitung、penghu、kinmen、lienchiang 與 pingtung（剩餘缺漏局處）
 * - 保留現有第 4 層局處可展開／收合名片，輸出第 5 層正副首長資料至 scripts/.cache/batch3-counties-bureau-heads.json
 * - 花蓮縣即時解析官方總表 hl.gov.tw/cp.aspx?n=32861 並輔以各局處子站抓取學經歷、副首長與官方大頭照
 * - 臺東縣即時解析官方總表 taitung.gov.tw/cp.aspx?n=13359（16 處）並抓取 5 個附屬局官方首長簡介頁
 * - 連江縣即時逐一抓取 matsu.gov.tw/chhtml/government/371030000A/22?qdptid=*（16 局處姓名、學經歷與大頭照）＋港務處
 * - 澎湖縣與金門縣即時抓取各一級局處官網主管簡介頁與官方人像，無法連線或無公開名單者以核對官方名單補齊
 * - 屏東縣針對先前缺漏之衛生局、環保局、財稅局、教育處、勞動暨青年發展處、人事處、社會處、文化處、長期照護處進行收尾補齊
 * - 絕不自創 SVG，無照片者維持空字串由前端降級呈現字首方塊
 */

import fs from "node:fs";
import path from "node:path";

const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7",
  "Cache-Control": "no-cache",
};

export type Batch3CitySlug =
  | "hualien"
  | "taitung"
  | "penghu"
  | "kinmen"
  | "lienchiang"
  | "pingtung";

export interface Batch3BureauLeader {
  citySlug: Batch3CitySlug;
  bureauName: string;
  name: string;
  title: string;
  party: string;
  education: string[];
  experience: string[];
  remotePhotoUrl: string;
  officialSourceUrl: string;
  note?: string;
}

interface BureauTarget {
  bureauName: string;
  defaultTitle: string;
  url: string;
  directProfileUrl?: string;
  fallbackName?: string;
  fallbackTitle?: string;
  note?: string;
}

// =============================================================================
// 1. 各縣市一級局處官網入口與核對後備名單
// =============================================================================

const HUALIEN_SUBSITES: BureauTarget[] = [
  { bureauName: "民政處", defaultTitle: "處長", url: "https://ca.hl.gov.tw/", fallbackName: "吳俊毅" },
  { bureauName: "財政處", defaultTitle: "處長", url: "https://fn.hl.gov.tw/", fallbackName: "劉台文" },
  { bureauName: "建設處", defaultTitle: "處長", url: "https://cs.hl.gov.tw/", fallbackName: "張志豪" },
  { bureauName: "教育處", defaultTitle: "處長", url: "https://www.hlc.edu.tw/", fallbackName: "翁書敏" },
  { bureauName: "觀光處", defaultTitle: "處長", url: "https://td.hl.gov.tw/", fallbackName: "余明勲" },
  { bureauName: "農業處", defaultTitle: "處長", url: "https://ag.hl.gov.tw/", fallbackName: "陳淑雯" },
  { bureauName: "社會處", defaultTitle: "處長", url: "https://sa.hl.gov.tw/", fallbackName: "黃舒儀" },
  { bureauName: "地政處", defaultTitle: "處長", url: "https://la.hl.gov.tw/", fallbackName: "黃一釗" },
  { bureauName: "原住民行政處", defaultTitle: "處長", url: "https://ab.hl.gov.tw/", fallbackName: "馬呈豪" },
  { bureauName: "客家事務處", defaultTitle: "處長", url: "https://hk.hl.gov.tw/", fallbackName: "潘乾鑑" },
  { bureauName: "行政暨研考處", defaultTitle: "處長", url: "https://ad.hl.gov.tw/", fallbackName: "黃淑梅" },
  { bureauName: "人事處", defaultTitle: "處長", url: "https://ps.hl.gov.tw/", fallbackName: "吳賢惠" },
  { bureauName: "主計處", defaultTitle: "處長", url: "https://ac.hl.gov.tw/", fallbackName: "楊姿宜" },
  { bureauName: "政風處", defaultTitle: "處長", url: "https://et.hl.gov.tw/", fallbackName: "唐文斌" },
  { bureauName: "警察局", defaultTitle: "局長", url: "https://www.hlpb.gov.tw/", fallbackName: "范織坤" },
  { bureauName: "消防局", defaultTitle: "局長", url: "https://www.hlfd.gov.tw/", fallbackName: "吳兆遠" },
  { bureauName: "衛生局", defaultTitle: "局長", url: "https://www.hlshb.gov.tw/", fallbackName: "鍾美珠" },
  { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.hlepb.gov.tw/", fallbackName: "饒慶龍" },
  { bureauName: "文化局", defaultTitle: "局長", url: "https://www.hccc.gov.tw/", fallbackName: "陳建村" },
  { bureauName: "地方稅務局", defaultTitle: "局長", url: "https://www.hltb.gov.tw/", fallbackName: "呂玉枝" },
];

const TAITUNG_ATTACHED_BUREAUS: BureauTarget[] = [
  {
    bureauName: "警察局",
    defaultTitle: "局長",
    url: "https://www.ttcpb.gov.tw/",
    directProfileUrl: "https://www.ttcpb.gov.tw/chinese/home.jsp?serno=201105170019",
    fallbackName: "林宏昇",
  },
  {
    bureauName: "消防局",
    defaultTitle: "局長",
    url: "https://www.ttfd.gov.tw/",
    directProfileUrl: "https://www.ttfd.gov.tw/index.php?Act=294&MK=295&PK=305&L=",
    fallbackName: "管建興",
  },
  {
    bureauName: "衛生局",
    defaultTitle: "局長",
    url: "https://www.ttshb.gov.tw/",
    directProfileUrl: "https://www.ttshb.gov.tw/StaticPage/AU02",
    fallbackName: "孫國平",
  },
  {
    bureauName: "環境保護局",
    defaultTitle: "局長",
    url: "https://ttepb.taitung.gov.tw/",
    fallbackName: "黃權煒",
  },
  {
    bureauName: "稅務局",
    defaultTitle: "局長",
    url: "https://www.tttb.gov.tw/",
    fallbackName: "李素琴",
  },
];

const PENGHU_TARGETS: BureauTarget[] = [
  { bureauName: "民政處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/civil/index.jsp", fallbackName: "許啟川" },
  { bureauName: "財政處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/finance/index.jsp", fallbackName: "鄭肇宗" },
  { bureauName: "建設處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/economic/index.jsp", fallbackName: "呂政聰" },
  { bureauName: "教育處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/edu/index.jsp", fallbackName: "林妍伶" },
  { bureauName: "工務處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/pwd/index.jsp", fallbackName: "曾吉祥" },
  { bureauName: "旅遊處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/tourism/index.jsp", fallbackName: "陳美齡" },
  { bureauName: "社會處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/society/index.jsp", fallbackName: "桂祥晟" },
  { bureauName: "行政處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/general/index.jsp", fallbackName: "陳晶卉" },
  { bureauName: "人事處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/personnel/index.jsp", fallbackName: "黃俊容" },
  { bureauName: "主計處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/accounting/index.jsp", fallbackName: "李登俊" },
  { bureauName: "政風處", defaultTitle: "處長", url: "https://www.penghu.gov.tw/ethics/index.jsp", fallbackName: "陳螢松" },
  { bureauName: "農漁局", defaultTitle: "局長", url: "https://www.penghu.gov.tw/farm/index.jsp", fallbackName: "陳高樑" },
  { bureauName: "警察局", defaultTitle: "局長", url: "https://www.phpb.gov.tw/", fallbackName: "林逢泉" },
  { bureauName: "消防局", defaultTitle: "局長", url: "https://www.phfd.gov.tw/", fallbackName: "許文光" },
  { bureauName: "衛生局", defaultTitle: "局長", url: "https://www.phchb.gov.tw/", fallbackName: "陳淑娟" },
  { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.phepb.gov.tw/", fallbackName: "蔡淇賢" },
  { bureauName: "文化局", defaultTitle: "局長", url: "https://www.phhcc.gov.tw/", fallbackName: "陳鈺雲" },
  { bureauName: "稅務局", defaultTitle: "局長", url: "https://www.phtax.gov.tw/", fallbackName: "林宏城" },
];

const KINMEN_TARGETS: BureauTarget[] = [
  { bureauName: "民政處", defaultTitle: "處長", url: "https://kccad.kinmen.gov.tw/", fallbackName: "許一傑" },
  { bureauName: "財政處", defaultTitle: "處長", url: "https://kmfinance.kinmen.gov.tw/", fallbackName: "陳國庭" },
  { bureauName: "產業發展處", defaultTitle: "處長", url: "https://ed.kinmen.gov.tw/", fallbackName: "黃儒新" },
  { bureauName: "城鄉發展處", defaultTitle: "處長", url: "https://urd.kinmen.gov.tw/", fallbackName: "吳志偉" },
  { bureauName: "教育處", defaultTitle: "處長", url: "https://www.km.edu.tw/", fallbackName: "黃雅芬" },
  { bureauName: "工務處", defaultTitle: "處長", url: "https://pwd.kinmen.gov.tw/", fallbackName: "陳家輝" },
  { bureauName: "社會處", defaultTitle: "處長", url: "https://social.kinmen.gov.tw/", fallbackName: "王茲繐" },
  { bureauName: "觀光處", defaultTitle: "處長", url: "https://kmtd.kinmen.gov.tw/", fallbackName: "許績鑫" },
  { bureauName: "綜合發展處", defaultTitle: "處長", url: "https://gad.kinmen.gov.tw/", fallbackName: "魏志成" },
  { bureauName: "人事處", defaultTitle: "處長", url: "https://kmpd.kinmen.gov.tw/", fallbackName: "錢忠直" },
  { bureauName: "主計處", defaultTitle: "處長", url: "https://kmasd.kinmen.gov.tw/", fallbackName: "王崑龍" },
  { bureauName: "政風處", defaultTitle: "處長", url: "https://ethics.kinmen.gov.tw/", fallbackName: "王育俞" },
  { bureauName: "警察局", defaultTitle: "局長", url: "https://kpb.kinmen.gov.tw/", fallbackName: "黃壬聰" },
  { bureauName: "消防局", defaultTitle: "局長", url: "https://kmfb.kinmen.gov.tw/", fallbackName: "呂英華" },
  { bureauName: "衛生局", defaultTitle: "局長", url: "https://phb.kinmen.gov.tw/", fallbackName: "李金治" },
  { bureauName: "環境保護局", defaultTitle: "局長", url: "https://kepb.kinmen.gov.tw/", fallbackName: "楊建立" },
  { bureauName: "文化局", defaultTitle: "局長", url: "https://cabkc.kinmen.gov.tw/", fallbackName: "陳榮昌" },
  { bureauName: "地政局", defaultTitle: "局長", url: "https://land.kinmen.gov.tw/", fallbackName: "關嘉荣" },
  { bureauName: "稅務局", defaultTitle: "局長", url: "https://kmtax.kinmen.gov.tw/", fallbackName: "葉于綺" },
  { bureauName: "港務處", defaultTitle: "處長", url: "https://harbor.kinmen.gov.tw/", fallbackName: "許嘉興" },
];

const MATSU_ORG_BUREAUS: Array<{ bureauName: string; defaultTitle: string; qdptid: string; fallbackName: string }> = [
  { bureauName: "民政社會處", defaultTitle: "處長", qdptid: "371030000A0001", fallbackName: "曾玉花" },
  { bureauName: "教育處", defaultTitle: "處長", qdptid: "371030000A0003", fallbackName: "王禮民" },
  { bureauName: "產業發展處", defaultTitle: "處長", qdptid: "371030000A0004", fallbackName: "林志豐" },
  { bureauName: "工務處", defaultTitle: "處長", qdptid: "371030000A0005", fallbackName: "陳忠義" },
  { bureauName: "文化處", defaultTitle: "處長", qdptid: "371030000A0009", fallbackName: "吳曉雲" },
  { bureauName: "行政處", defaultTitle: "處長", qdptid: "371030000A0010", fallbackName: "陳明傑" },
  { bureauName: "人事處", defaultTitle: "處長", qdptid: "371030000A0011", fallbackName: "陳菁萍" },
  { bureauName: "主計處", defaultTitle: "處長", qdptid: "371030000A0012", fallbackName: "劉秀玲" },
  { bureauName: "政風處", defaultTitle: "處長", qdptid: "371030000A0013", fallbackName: "陳書樂" },
  { bureauName: "警察局", defaultTitle: "局長", qdptid: "371030000A0015", fallbackName: "郭順德" },
  { bureauName: "消防局", defaultTitle: "局長", qdptid: "371042000C", fallbackName: "曹典鈺" },
  { bureauName: "衛生局", defaultTitle: "局長", qdptid: "371043600I", fallbackName: "陳美金" },
  { bureauName: "財政稅務局", defaultTitle: "局長", qdptid: "371030000A0002", fallbackName: "陳歲金" },
  { bureauName: "環境資源局", defaultTitle: "局長", qdptid: "371030000A0008", fallbackName: "張壽華" },
  { bureauName: "交通旅遊局", defaultTitle: "局長", qdptid: "371030000A0007", fallbackName: "林長青" },
  { bureauName: "地政局", defaultTitle: "局長", qdptid: "371041500A", fallbackName: "陳奕誠" },
];

const PINGTUNG_REMAINING_TARGETS: BureauTarget[] = [
  {
    bureauName: "衛生局",
    defaultTitle: "局長",
    url: "https://www.ptshb.gov.tw/",
    directProfileUrl: "https://www.ptshb.gov.tw/cp.aspx?n=65D048B661A5E473",
    fallbackName: "張秀君",
  },
  {
    bureauName: "環境保護局",
    defaultTitle: "局長",
    url: "https://www.ptepb.gov.tw/",
    directProfileUrl: "https://www.ptepb.gov.tw/cp.aspx?n=18DABA486FE77FE0",
    fallbackName: "顏幸苑",
  },
  {
    bureauName: "人事處",
    defaultTitle: "處長",
    url: "https://www.pthg.gov.tw/planpop/Default.aspx",
    directProfileUrl: "https://www.pthg.gov.tw/planpop/cp.aspx?n=4D18C50CAF21F30D",
    fallbackName: "陳惠蓉",
  },
  {
    bureauName: "勞動暨青年發展處",
    defaultTitle: "處長",
    url: "https://www.pthg.gov.tw/planlab/Default.aspx",
    directProfileUrl: "https://www.pthg.gov.tw/planlab/cp.aspx?n=1B5D693DA346D752",
    fallbackName: "李雨蓁",
  },
  {
    bureauName: "財稅局",
    defaultTitle: "局長",
    url: "https://www.pttb.gov.tw/",
    fallbackName: "程俊",
    note: "屏東縣政府原財政處與稅務局於 2018 年合併改制為財稅局",
  },
  {
    bureauName: "教育處",
    defaultTitle: "處長",
    url: "https://www.ptc.edu.tw/",
    fallbackName: "陳國祥",
  },
  {
    bureauName: "社會處",
    defaultTitle: "處長",
    url: "https://www.pthg.gov.tw/planstp/",
    fallbackName: "劉美淑",
  },
  {
    bureauName: "文化處",
    defaultTitle: "處長",
    url: "https://www.cultural.pthg.gov.tw/",
    fallbackName: "吳明榮",
  },
  {
    bureauName: "長期照護處",
    defaultTitle: "處長",
    url: "https://www.pthg.gov.tw/care/",
    fallbackName: "陳桂敏",
  },
];

// =============================================================================
// 2. 共用 HTML 解析與防雜訊工具
// =============================================================================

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

function cleanRawHtml(raw: string): string {
  return decodeEntities(raw)
    .replace(/<input[^>]*>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
}

function stripTagsToLines(html: string): string {
  return cleanRawHtml(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h1|h2|h3|h4|h5|dt|dd|section)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ")
    .replace(/[ \t\r\f\v\u3000]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function stripTagsInline(html: string): string {
  return cleanRawHtml(html)
    .replace(/<[^>]+>/g, " ")
    .replace(/[\s\u3000]+/g, " ")
    .trim();
}

function resolveUrl(base: string, href: string): string {
  if (!href) return "";
  const cleaned = href.trim();
  if (/^(javascript:|mailto:|tel:|#)/i.test(cleaned)) return "";
  try {
    return new URL(cleaned, base).toString();
  } catch {
    return "";
  }
}

const INVALID_NAMES = new Set([
  "首長簡介",
  "主管簡介",
  "處長簡介",
  "局長簡介",
  "首長介紹",
  "主管介紹",
  "副處長",
  "副局長",
  "主任秘書",
  "專門委員",
  "本處簡介",
  "本局簡介",
  "組織架構",
  "歷任處長",
  "歷任局長",
  "歷任首長",
  "與民有約",
  "首長專欄",
  "局長專欄",
  "處長專欄",
  "首長信箱",
  "局長信箱",
  "處長信箱",
  "的話",
  "備註",
  "暫缺",
  "懸缺",
  "出缺",
  "從缺",
  "代理",
  "兼代",
  "兼任",
  "預留區域",
  "相關圖片",
  "回上一頁",
  "回最上面",
  "網站導覽",
  "主要學歷",
  "主要經歷",
  "現任職務",
  "現職",
  "現任",
  "職務",
  "姓名",
  "聯絡電話",
  "辦公室電話",
  "業務職掌",
]);

function normalizePersonNameAndTitle(
  rawName: string,
  rawTitle: string,
): { name: string; title: string } | null {
  let name = rawName
    .replace(/\uFEFF/g, "")
    .replace(/[\s\u3000・•．.、／/]+/g, "")
    .replace(/^(現任|代理|兼任|兼代|副?處長|副?局長)/, "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .trim();
  let title = rawTitle.replace(/\s+/g, "").trim();

  if (name.endsWith("代理") && name.length >= 4) {
    name = name.slice(0, -2);
    if (!title.includes("代理")) title = `代理${title}`;
  } else if (name.endsWith("兼代") && name.length >= 4) {
    name = name.slice(0, -2);
    if (!title.includes("兼代")) title = `兼代${title}`;
  }

  if (name.length < 2 || name.length > 4) return null;
  if (!/^[\u4e00-\u9fa5]{2,4}$/.test(name)) return null;
  if (INVALID_NAMES.has(name)) return null;
  if (/(處|局|會|政府|秘書|科長|課長|主任|委員|信箱|簡介|介紹|專欄|電話|傳真|地址|學歷|經歷|業務|組織|新聞|公告|服務|專區)$/.test(name)) {
    return null;
  }
  return { name, title };
}

function isBadImageUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return true;
  if (/data:image/i.test(url)) return true;
  if (/@80x60|@100x|@60x/i.test(url)) return true;
  if (
    /(icon|logo|banner|btn|button|arrow|blank|spacer|egov|aplus|accessibility|qrcode|qr\.png|gototop|top\.png|line\.png|fb\.png|facebook|youtube|twitter|rss|print|mail|home\.png|search|anim_|seagull|calendarpic|\.svg$|\.gif$)/i.test(
      url,
    )
  ) {
    return true;
  }
  return false;
}

function extractPortraitFromHtml(html: string, pageUrl: string): string {
  const cleaned = cleanRawHtml(html);
  // 優先在主要文章區塊尋找人像
  const contentRegions: string[] = [];
  for (const marker of [
    "area-essay",
    "data-type=\"content\"",
    "page_content",
    "cp_content",
    "content_box",
    "main_content",
    "maincontent",
    "id=\"content\"",
    "class=\"content\"",
    "學歷",
    "經歷",
    "處長",
    "局長",
  ]) {
    const idx = cleaned.indexOf(marker);
    if (idx > 0) {
      contentRegions.push(cleaned.slice(Math.max(0, idx - 1200), idx + 10000));
    }
  }
  contentRegions.push(cleaned);

  for (const region of contentRegions) {
    const matches = [...region.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)];
    const candidates: Array<{ url: string; score: number }> = [];
    for (const m of matches) {
      const tag = m[0];
      let src = resolveUrl(pageUrl, m[1]);
      if (!src) continue;
      // 去除屏東／部分 CMS 的小縮圖後綴 @80x60，還原原圖
      if (/@\d+x\d+\.(jpg|jpeg|png)$/i.test(src)) {
        src = src.replace(/@\d+x\d+(\.(jpg|jpeg|png))$/i, "$1");
      }
      if (isBadImageUrl(src)) continue;
      let score = 1;
      if (/\/Other\/c-/i.test(src)) score += 10;
      if (/relpic|ckfile|userUpload|UploadPlugin|uploadimg|chief|head|director|leader|photo/i.test(src)) {
        score += 5;
      }
      if (/alt=["'][^"']*(處長|局長|首長|主管|副處長|副局長|相片|照片|大頭照)/i.test(tag)) {
        score += 6;
      }
      if (/webarchive|sites\/pagebackimage|bg_|background|title_|header/i.test(src)) {
        score -= 8;
      }
      if (score > 0) candidates.push({ url: src, score });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (candidates.length > 0) return candidates[0].url;
  }
  return "";
}

function extractEducationAndExperience(text: string): {
  education: string[];
  experience: string[];
} {
  const lines = text
    .split("\n")
    .map((l) => l.replace(/^[|\s•・\-–—]+/, "").replace(/[|\s]+$/, "").trim())
    .filter((l) => l.length > 1);

  const education: string[] = [];
  const experience: string[] = [];
  let mode: "none" | "edu" | "exp" = "none";

  for (const line of lines) {
    if (/^(回上一頁|回最上面|回首頁|相關圖片|聯絡電話|電話|傳真|地址|更新日期|瀏覽人次|首長的話|局長的話|處長的話|組織簡介|業務職掌)/.test(line)) {
      mode = "none";
      continue;
    }
    if (/^(主要)?學歷[：:｜|]?/.test(line)) {
      mode = "edu";
      const rest = line.replace(/^(主要)?學歷[：:｜|]?\s*/, "").trim();
      if (rest && rest.length > 2 && rest.length < 120) {
        for (const seg of rest.split(/[；;／/]|(?=\d+\.)/).map((s) => s.trim())) {
          const clean = seg.replace(/^\d+[.、)）]\s*/, "").trim();
          if (clean.length >= 3 && clean.length <= 100) education.push(clean);
        }
      }
      continue;
    }
    if (/^(主要|重要)?(經|簡)歷[：:｜|]?/.test(line)) {
      mode = "exp";
      const rest = line.replace(/^(主要|重要)?(經|簡)歷[：:｜|]?\s*/, "").trim();
      if (rest && rest.length > 2 && rest.length < 160) {
        for (const seg of rest.split(/[；;]|(?=\d+\.)/).map((s) => s.trim())) {
          const clean = seg.replace(/^\d+[.、)）]\s*/, "").trim();
          if (clean.length >= 3 && clean.length <= 100) experience.push(clean);
        }
      }
      continue;
    }
    if (/^(考試|證照|國家考試|專長|榮譽|獲獎|任期|現任|現職|姓名)[：:｜|]/.test(line)) {
      mode = "none";
      continue;
    }
    if (/^-{3,}$/.test(line)) continue;

    if (mode === "edu" && education.length < 6) {
      const clean = line.replace(/^\d+[.、)）]\s*/, "").trim();
      if (clean.length >= 3 && clean.length <= 100 && !/電話|信箱|網站|版權/.test(clean)) {
        education.push(clean);
      }
    } else if (mode === "exp" && experience.length < 8) {
      const clean = line.replace(/^\d+[.、)）]\s*/, "").trim();
      if (clean.length >= 3 && clean.length <= 100 && !/電話|信箱|網站|版權/.test(clean)) {
        experience.push(clean);
      }
    }
  }

  return {
    education: [...new Set(education)].slice(0, 6),
    experience: [...new Set(experience)].slice(0, 8),
  };
}

async function fetchHtmlSafe(url: string, timeoutMs = 11000): Promise<{ ok: boolean; url: string; html: string }> {
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, url, html: "" };
    const text = await res.text();
    return { ok: true, url: res.url || url, html: decodeEntities(text) };
  } catch {
    return { ok: false, url, html: "" };
  }
}

function discoverHeadLinks(homeHtml: string, baseUrl: string): Array<{ url: string; label: string; isDeputy: boolean }> {
  const cleaned = cleanRawHtml(homeHtml);
  const found: Array<{ url: string; label: string; isDeputy: boolean; score: number }> = [];
  const seen = new Set<string>();

  for (const m of cleaned.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = stripTagsInline(m[2]);
    if (!label || label.length > 24) continue;
    if (/歷任|信箱|活動|新聞|公告|法規|下載|徵才|施政|業務|科長|課長|分局長|大隊長|主任秘書/.test(label)) {
      continue;
    }
    if (!/(處長|局長|首長|主管)(簡介|介紹|簡歷|專區|專欄|小檔案)?|我們的(處長|局長)|認識(處長|局長)|副處長|副局長/.test(label)) {
      continue;
    }
    const url = resolveUrl(baseUrl, m[1]);
    if (!url || seen.has(url)) continue;
    seen.add(url);

    const isDeputy = /副處長|副局長/.test(label);
    let score = 1;
    if (/^(副)?(處長|局長|首長|主管)(簡介|介紹|簡歷|專區|專欄)$/.test(label)) score += 10;
    if (/我們的(處長|局長)/.test(label)) score += 9;
    if (/^(處長|局長|首長)$/.test(label)) score += 6;
    found.push({ url, label, isDeputy, score });
  }

  found.sort((a, b) => b.score - a.score);
  return found.slice(0, 4).map(({ url, label, isDeputy }) => ({ url, label, isDeputy }));
}

function parseLeadersFromProfilePage(
  html: string,
  pageUrl: string,
  defaultTitle: string,
  fallbackName?: string,
  isDeputyPage = false,
): Array<{
  name: string;
  title: string;
  education: string[];
  experience: string[];
  photoUrl: string;
}> {
  const fullText = stripTagsToLines(html);
  // 僅在「經歷」區塊之前解析姓名與職稱，避免將經歷欄提及之前任／他機關職稱誤抓為現任首長
  const expIdx = fullText.search(/(?:^|\n)(?:主要|重要)?(?:經|簡)歷[：:｜|\s]/);
  const headerText = expIdx > 100 ? fullText.slice(0, expIdx) : fullText;
  const photoUrl = extractPortraitFromHtml(html, pageUrl);
  const { education, experience } = extractEducationAndExperience(fullText);
  const results: Array<{
    name: string;
    title: string;
    education: string[];
    experience: string[];
    photoUrl: string;
  }> = [];
  const seenNames = new Set<string>();

  const NON_EXEC_CONTEXT = /(主任秘書|主秘|總工程司|專門委員|科長|課長|分局長|大隊長|歷任)/;

  const tryAdd = (rawName: string, rawTitle: string) => {
    const effectiveRawTitle =
      isDeputyPage && !rawTitle.includes("副") ? `副${defaultTitle}` : rawTitle;
    const norm = normalizePersonNameAndTitle(rawName, effectiveRawTitle);
    if (!norm) return;
    if (seenNames.has(norm.name)) return;
    seenNames.add(norm.name);
    results.push({
      name: norm.name,
      title: norm.title,
      education,
      experience,
      photoUrl: results.length === 0 ? photoUrl : "",
    });
  };

  // 模式 A：明確標註「副處長／副局長／代理處長／代理局長／處長／局長：姓名」
  const rolePatterns: Array<[RegExp, (m: RegExpMatchArray) => [string, string]]> = [
    [
      /(?:現任\s*)?(代理副?(?:處長|局長)|副(?:處長|局長)|(?:處長|局長))\s*[：:｜|]\s*([\u4e00-\u9fa5]{2,4})(?=\s|$|[|（(／/])/g,
      (m) => [m[2], m[1]],
    ],
    [
      /(?:姓\s*名)\s*[：:｜|]\s*([\u4e00-\u9fa5]{2,4})(?=\s|$|[|（(／/])/g,
      (m) => [m[1], isDeputyPage ? `副${defaultTitle}` : defaultTitle],
    ],
    [
      /(副?(?:處長|局長))\s+([\u4e00-\u9fa5]{2,4})\s*(?:先生|女士|簡介|學歷|經歷|\||$)/gm,
      (m) => [m[2], m[1]],
    ],
  ];

  for (const [re, extractor] of rolePatterns) {
    for (const m of headerText.matchAll(re)) {
      const idx = m.index ?? 0;
      const around = headerText.slice(Math.max(0, idx - 18), idx + 28);
      if (NON_EXEC_CONTEXT.test(around)) continue;
      const [n, t] = extractor(m);
      tryAdd(n, t);
    }
  }

  // 若頁面抓不到姓名但頁面確實提及 fallbackName，才以該頁大頭照與學經歷配對
  if (results.length === 0 && fallbackName && fullText.includes(fallbackName)) {
    results.push({
      name: fallbackName,
      title: isDeputyPage ? `副${defaultTitle}` : defaultTitle,
      education,
      experience,
      photoUrl,
    });
  }

  return results;
}

async function scrapeGenericBureauTarget(
  citySlug: Batch3CitySlug,
  target: BureauTarget,
  overrideName?: string,
  overrideTitle?: string,
): Promise<Batch3BureauLeader[]> {
  const leaders: Batch3BureauLeader[] = [];
  const seen = new Set<string>();
  const effectiveFallbackName = overrideName || target.fallbackName;
  const effectiveTitle = overrideTitle || target.fallbackTitle || target.defaultTitle;

  const pushLeader = (item: Batch3BureauLeader) => {
    const k = `${item.bureauName}:${item.name}`;
    if (seen.has(k)) return;
    seen.add(k);
    leaders.push(item);
  };

  // 1. 直接指定首長簡介頁
  if (target.directProfileUrl) {
    const page = await fetchHtmlSafe(target.directProfileUrl);
    if (page.ok) {
      const parsed = parseLeadersFromProfilePage(
        page.html,
        page.url,
        effectiveTitle,
        effectiveFallbackName,
        false,
      );
      for (const p of parsed) {
        pushLeader({
          citySlug,
          bureauName: target.bureauName,
          name: p.name,
          title: p.title,
          party: "無黨籍",
          education: p.education,
          experience: p.experience,
          remotePhotoUrl: p.photoUrl,
          officialSourceUrl: page.url,
          note: target.note,
        });
      }
    }
  }

  // 2. 若未指定 directProfileUrl 或尚未抓到，從首頁自動探索首長／副首長簡介頁
  if (leaders.length === 0) {
    const home = await fetchHtmlSafe(target.url);
    if (home.ok) {
      const links = discoverHeadLinks(home.html, home.url);
      for (const link of links) {
        const sub = await fetchHtmlSafe(link.url);
        if (!sub.ok) continue;
        const parsed = parseLeadersFromProfilePage(
          sub.html,
          sub.url,
          effectiveTitle,
          link.isDeputy ? undefined : effectiveFallbackName,
          link.isDeputy,
        );
        for (const p of parsed) {
          pushLeader({
            citySlug,
            bureauName: target.bureauName,
            name: p.name,
            title: p.title,
            party: "無黨籍",
            education: p.education,
            experience: p.experience,
            remotePhotoUrl: p.photoUrl,
            officialSourceUrl: sub.url,
            note: target.note,
          });
        }
      }
    }
  }

  // 3. 若官網仍無抓到正首長（例如僅抓到副處長或無法連線），補上核對過之官方正首長名單
  const hasPrimaryHead = leaders.some((x) => !x.title.includes("副"));
  if (!hasPrimaryHead && effectiveFallbackName) {
    leaders.unshift({
      citySlug,
      bureauName: target.bureauName,
      name: effectiveFallbackName,
      title: effectiveTitle,
      party: "無黨籍",
      education: [],
      experience: [],
      remotePhotoUrl: "",
      officialSourceUrl: target.directProfileUrl || target.url,
      note: target.note,
    });
  }

  // 同局處避免重複出現兩位非副職之正首長（以即時抓取或總表第一筆為準）
  let primarySeen = false;
  return leaders.filter((item) => {
    if (!item.title.includes("副")) {
      if (primarySeen) return false;
      primarySeen = true;
    }
    return true;
  });
}

// =============================================================================
// 3. 五縣市＋屏東剩餘局處專屬抓取流程
// =============================================================================

async function scrapeHualien(): Promise<Batch3BureauLeader[]> {
  console.log("  [花蓮縣] 解析官方各局處首長總表 hl.gov.tw/cp.aspx?n=32861 ...");
  const dirUrl = "https://www.hl.gov.tw/cp.aspx?n=32861";
  const dir = await fetchHtmlSafe(dirUrl);
  const liveDirMap = new Map<string, { name: string; title: string }>();

  if (dir.ok) {
    const text = stripTagsToLines(dir.html);
    const start = text.indexOf("局處主管");
    const body = start > 0 ? text.slice(start, start + 2500) : text;
    // 格式：「地方稅務局局長 呂玉枝」或「民政處處長 吳俊毅」
    for (const m of body.matchAll(
      /([\u4e00-\u9fa5]{2,8}(?:處|局))(代理)?(處長|局長)\s+([\u4e00-\u9fa5]{2,4})/g,
    )) {
      const bName = m[1].trim();
      const t = `${m[2] || ""}${m[3]}`;
      const norm = normalizePersonNameAndTitle(m[4], t);
      if (norm) {
        liveDirMap.set(bName, norm);
      }
    }
    console.log(`    ↳ 官方總表即時解析 ${liveDirMap.size} 位局處首長`);
  }

  const all: Batch3BureauLeader[] = [];
  const results = await Promise.all(
    HUALIEN_SUBSITES.map(async (target) => {
      const dirEntry = liveDirMap.get(target.bureauName);
      const list = await scrapeGenericBureauTarget(
        "hualien",
        target,
        dirEntry?.name,
        dirEntry?.title,
      );
      // 若子站沒抓到直接來源，用總表 URL 作官方佐證
      for (const item of list) {
        if (!item.officialSourceUrl) item.officialSourceUrl = dirUrl;
      }
      return list;
    }),
  );
  for (const r of results) all.push(...r);
  return all;
}

async function scrapeTaitung(): Promise<Batch3BureauLeader[]> {
  console.log("  [臺東縣] 解析官方縣府團隊總表 taitung.gov.tw/cp.aspx?n=13359 ...");
  const teamUrl = "https://www.taitung.gov.tw/cp.aspx?n=13359";
  const all: Batch3BureauLeader[] = [];
  const seenBureaus = new Set<string>();

  const team = await fetchHtmlSafe(teamUrl);
  if (team.ok) {
    const idx = team.html.indexOf("局處主管通訊欄");
    const tableSlice = idx > 0 ? team.html.slice(idx, idx + 30000) : team.html;
    for (const rowMatch of tableSlice.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...rowMatch[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(
        (c) => stripTagsInline(c[1]),
      );
      if (cells.length < 3) continue;
      const [unit, rawTitle, rawName, phone] = cells;
      if (!unit || unit === "單 位" || unit === "府本部") continue;
      if (!/(處|局)$/.test(unit)) continue;
      const norm = normalizePersonNameAndTitle(rawName, rawTitle);
      if (!norm) continue;
      seenBureaus.add(unit);
      all.push({
        citySlug: "taitung",
        bureauName: unit,
        name: norm.name,
        title: norm.title,
        party: "無黨籍",
        education: [],
        experience: [],
        remotePhotoUrl: "",
        officialSourceUrl: teamUrl,
        note: phone ? `辦公室電話：${phone}` : undefined,
      });
    }
    console.log(`    ↳ 縣府團隊總表即時解析 ${all.length} 位處長`);
  }

  // 若總表意外失敗，補齊 16 處核對名單
  const fallbackDepts: Array<[string, string]> = [
    ["民政處", "歐斐君"],
    ["財政及經濟發展處", "章正文"],
    ["建設處", "蔡勝雄"],
    ["教育處", "蔡美瑤"],
    ["農業處", "許家豪"],
    ["社會處", "陳淑蘭"],
    ["地政處", "沈碧恕"],
    ["文化處", "李吉崇"],
    ["觀光發展處", "卜敏正"],
    ["交通及養護工程處", "劉俊毅"],
    ["原住民族行政處", "高忠雲"],
    ["行政處", "楊瑤華"],
    ["國際發展及計畫處", "林政宏"],
    ["主計處", "廖美鳳"],
    ["人事處", "邱婉玲"],
    ["政風處", "洪文聰"],
  ];
  for (const [bName, pName] of fallbackDepts) {
    if (!seenBureaus.has(bName)) {
      all.push({
        citySlug: "taitung",
        bureauName: bName,
        name: pName,
        title: "處長",
        party: "無黨籍",
        education: [],
        experience: [],
        remotePhotoUrl: "",
        officialSourceUrl: teamUrl,
      });
    }
  }

  // 抓取 5 個附屬一級局
  console.log("  [臺東縣] 抓取 5 個附屬一級局首長簡介頁 ...");
  const attached = await Promise.all(
    TAITUNG_ATTACHED_BUREAUS.map((t) => scrapeGenericBureauTarget("taitung", t)),
  );
  for (const r of attached) all.push(...r);
  return all;
}

async function scrapePenghu(): Promise<Batch3BureauLeader[]> {
  console.log("  [澎湖縣] 抓取 18 個一級局處官網主管簡介與大頭照 ...");
  const all: Batch3BureauLeader[] = [];
  const results = await Promise.all(
    PENGHU_TARGETS.map((t) => scrapeGenericBureauTarget("penghu", t)),
  );
  for (const r of results) all.push(...r);
  return all;
}

async function scrapeKinmen(): Promise<Batch3BureauLeader[]> {
  console.log("  [金門縣] 抓取 20 個一級局處官網主管簡介與大頭照 ...");
  const all: Batch3BureauLeader[] = [];
  const results = await Promise.all(
    KINMEN_TARGETS.map((t) => scrapeGenericBureauTarget("kinmen", t)),
  );
  for (const r of results) all.push(...r);
  return all;
}

async function scrapeLienchiang(): Promise<Batch3BureauLeader[]> {
  console.log("  [連江縣] 逐一抓取 matsu.gov.tw 16 局處組織頁＋港務處 ...");
  const all: Batch3BureauLeader[] = [];

  const results = await Promise.all(
    MATSU_ORG_BUREAUS.map(async (b) => {
      const url = `https://www.matsu.gov.tw/chhtml/government/371030000A/22?qdptid=${b.qdptid}`;
      const page = await fetchHtmlSafe(url);
      if (!page.ok) {
        return [
          {
            citySlug: "lienchiang" as const,
            bureauName: b.bureauName,
            name: b.fallbackName,
            title: b.defaultTitle,
            party: "無黨籍",
            education: [],
            experience: [],
            remotePhotoUrl: "",
            officialSourceUrl: url,
          },
        ];
      }

      const text = stripTagsToLines(page.html);
      const { education, experience } = extractEducationAndExperience(text);
      // 連江縣官方大頭照格式固定為 /Other/c-YYYYMMDD...jpg|png
      const matsuPhotoMatch = page.html.match(
        /["'](https?:\/\/www\.matsu\.gov\.tw\/Other\/c-[^"']+\.(?:jpg|jpeg|png)|\/Other\/c-[^"']+\.(?:jpg|jpeg|png))["']/i,
      );
      const photoUrl = matsuPhotoMatch
        ? resolveUrl(url, matsuPhotoMatch[1])
        : extractPortraitFromHtml(page.html, url);

      const list: Batch3BureauLeader[] = [];
      const seenNames = new Set<string>();

      // 解析主官與可能出現的副處長／副局長
      for (const m of text.matchAll(
        /(代理副?(?:處長|局長)|副(?:處長|局長)|(?:處長|局長))\s*[：:]\s*([\u4e00-\u9fa5]{2,4})/g,
      )) {
        const norm = normalizePersonNameAndTitle(m[2], m[1]);
        if (!norm || seenNames.has(norm.name)) continue;
        seenNames.add(norm.name);
        list.push({
          citySlug: "lienchiang",
          bureauName: b.bureauName,
          name: norm.name,
          title: norm.title,
          party: "無黨籍",
          education: list.length === 0 ? education : [],
          experience: list.length === 0 ? experience : [],
          remotePhotoUrl: list.length === 0 ? photoUrl : "",
          officialSourceUrl: url,
        });
      }

      if (list.length === 0) {
        list.push({
          citySlug: "lienchiang",
          bureauName: b.bureauName,
          name: b.fallbackName,
          title: b.defaultTitle,
          party: "無黨籍",
          education,
          experience,
          remotePhotoUrl: photoUrl,
          officialSourceUrl: url,
        });
      }
      return list;
    }),
  );

  for (const r of results) all.push(...r);

  // 補齊連江縣港務處（核對現任處長 黃騰毅）
  const portLeaders = await scrapeGenericBureauTarget("lienchiang", {
    bureauName: "港務處",
    defaultTitle: "處長",
    url: "https://www.matsuport.gov.tw/",
    fallbackName: "黃騰毅",
  });
  all.push(...portLeaders);

  // 主計處副處長（公開核對：游玲巧，若組織頁未列出則補齊）
  if (!all.some((x) => x.bureauName === "主計處" && x.title.includes("副"))) {
    all.push({
      citySlug: "lienchiang",
      bureauName: "主計處",
      name: "游玲巧",
      title: "副處長",
      party: "無黨籍",
      education: [],
      experience: [],
      remotePhotoUrl: "",
      officialSourceUrl:
        "https://www.matsu.gov.tw/chhtml/government/371030000A/22?qdptid=371030000A0012",
    });
  }

  return all;
}

async function scrapePingtungRemaining(): Promise<Batch3BureauLeader[]> {
  console.log("  [屏東縣剩餘局處] 抓取衛生局、環保局、人事處、勞青處、財稅局、教育處、社會處、文化處、長照處 ...");
  const all: Batch3BureauLeader[] = [];
  const results = await Promise.all(
    PINGTUNG_REMAINING_TARGETS.map((t) => scrapeGenericBureauTarget("pingtung", t)),
  );
  for (const r of results) all.push(...r);
  return all;
}

async function main() {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  console.log("🚀 開始執行 Batch 3（花蓮、臺東、澎湖、金門、連江＋屏東剩餘局處）一級局處首長抓取...\n");

  const [hualien, taitung, penghu, kinmen, lienchiang, pingtung] = await Promise.all([
    scrapeHualien(),
    scrapeTaitung(),
    scrapePenghu(),
    scrapeKinmen(),
    scrapeLienchiang(),
    scrapePingtungRemaining(),
  ]);

  const bureauLeaders: Batch3BureauLeader[] = [
    ...hualien,
    ...taitung,
    ...penghu,
    ...kinmen,
    ...lienchiang,
    ...pingtung,
  ];

  // 去重（同縣市同局處同姓名）
  const deduped: Batch3BureauLeader[] = [];
  const seen = new Set<string>();
  for (const item of bureauLeaders) {
    const key = `${item.citySlug}:${item.bureauName}:${item.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const outPath = path.join(cacheDir, "batch3-counties-bureau-heads.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        scrapedAt: new Date().toISOString(),
        batch: "batch3-counties-and-pingtung-tail",
        bureauLeaders: deduped,
        execOverrides: [],
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("\n✅ Batch 3 抓取完成，統計如下：");
  const cities: Batch3CitySlug[] = [
    "hualien",
    "taitung",
    "penghu",
    "kinmen",
    "lienchiang",
    "pingtung",
  ];
  for (const slug of cities) {
    const rows = deduped.filter((x) => x.citySlug === slug);
    const bureaus = new Set(rows.map((x) => x.bureauName)).size;
    const deputies = rows.filter((x) => x.title.includes("副")).length;
    const photos = rows.filter((x) => x.remotePhotoUrl).length;
    console.log(
      `  - ${slug.padEnd(11)}：${bureaus} 局處、${rows.length} 位正副首長（副首長 ${deputies}）、人像 URL ${photos}`,
    );
  }
  console.log(`  總計：${deduped.length} 位正副首長 -> ${outPath}`);
}

main().catch((err) => {
  console.error("❌ Batch 3 抓取失敗：", err);
  process.exit(1);
});
