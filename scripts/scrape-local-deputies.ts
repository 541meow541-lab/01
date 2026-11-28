/**
 * 全臺 22 縣市一級局處「副首長（副局長／副處長／副主任委員）」專項補齊抓取腳本
 *
 * - 嚴格僅補齊各縣市既有第 4 層局處名片底下的第 5 層副首長子節點，不動正首長、中央政府、議會與前端
 * - 策略一：高雄市政府人事處官方主管名錄（kpdforum.kcg.gov.tw/Manager2/）逐局解析全 32 一級機關副首長
 * - 策略二：臺北市政府全 31 一級局處（*.gov.taipei）2 層深入抓取副局長／副處長／副主委簡介頁與官方人像
 * - 策略三：自動載入全臺 22 縣市既有快取之局處官網入口＋補齊子站網址，以併發池執行 2 層副首長／主管簡介／通訊錄探勘
 * - 嚴格去重（排除既有正首長與既有副首長），排除「經歷欄誤抓」與非一級副首長職稱（科長／主秘／副總工程司／副分局長等）
 * - 輸出至 scripts/.cache/local-bureau-deputies.json，絕不自創 SVG，無照片者降級字首方塊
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

export interface DeputyBureauLeader {
  citySlug: string;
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

interface ExistingCacheLeader {
  citySlug: string;
  bureauName: string;
  name: string;
  title: string;
  officialSourceUrl?: string;
}

interface BureauCrawlTarget {
  citySlug: string;
  bureauName: string;
  defaultDeputyTitle: string;
  urls: string[];
}

// =============================================================================
// 1. 補充各縣市一級局處官網入口（補足原僅從市府總表抓取而缺子站網址之縣市）
// =============================================================================

const TAIPEI_BUREAU_URLS: Array<[string, string, string]> = [
  ["秘書處", "副秘書長", "https://sec.gov.taipei/"],
  ["民政局", "副局長", "https://ca.gov.taipei/"],
  ["財政局", "副局長", "https://dof.gov.taipei/"],
  ["教育局", "副局長", "https://www.doe.gov.taipei/"],
  ["產業發展局", "副局長", "https://www.doed.gov.taipei/"],
  ["工務局", "副局長", "https://pwd.gov.taipei/"],
  ["交通局", "副局長", "https://www.dot.gov.taipei/"],
  ["社會局", "副局長", "https://dosw.gov.taipei/"],
  ["勞動局", "副局長", "https://bola.gov.taipei/"],
  ["警察局", "副局長", "https://police.gov.taipei/"],
  ["衛生局", "副局長", "https://health.gov.taipei/"],
  ["環境保護局", "副局長", "https://www.dep.gov.taipei/"],
  ["都市發展局", "副局長", "https://www.udd.gov.taipei/"],
  ["文化局", "副局長", "https://culture.gov.taipei/"],
  ["消防局", "副局長", "https://www.119.gov.taipei/"],
  ["捷運工程局", "副局長", "https://www.dorts.gov.taipei/"],
  ["臺北自來水事業處", "副處長", "https://www.water.gov.taipei/"],
  ["翡翠水庫管理局", "副局長", "https://www.feitsui.gov.taipei/"],
  ["觀光傳播局", "副局長", "https://www.tpedoit.gov.taipei/"],
  ["地政局", "副局長", "https://land.gov.taipei/"],
  ["兵役局", "副局長", "https://docms.gov.taipei/"],
  ["體育局", "副局長", "https://sports.gov.taipei/"],
  ["資訊局", "副局長", "https://doit.gov.taipei/"],
  ["法務局", "副局長", "https://legalaffairs.gov.taipei/"],
  ["青年局", "副局長", "https://tpyd.gov.taipei/"],
  ["研究發展考核委員會", "副主任委員", "https://rdec.gov.taipei/"],
  ["原住民族事務委員會", "副主任委員", "https://ipc.gov.taipei/"],
  ["客家事務委員會", "副主任委員", "https://hac.gov.taipei/"],
  ["主計處", "副處長", "https://dbas.gov.taipei/"],
  ["人事處", "副處長", "https://dop.gov.taipei/"],
  ["政風處", "副處長", "https://doge.gov.taipei/"],
];

const EXTRA_COUNTY_SUBSITES: Array<[string, string, string, string]> = [
  // 苗栗縣各一級局處子站
  ["miaoli", "民政處", "副處長", "https://www.miaoli.gov.tw/civil_affairs/"],
  ["miaoli", "財政處", "副處長", "https://www.miaoli.gov.tw/finance/"],
  ["miaoli", "水利處", "副處長", "https://www.miaoli.gov.tw/economic_affairs/"],
  ["miaoli", "交通工務處", "副處長", "https://www.miaoli.gov.tw/public_works/"],
  ["miaoli", "教育處", "副處長", "https://www.mlc.edu.tw/System/main/Home/Index.php"],
  ["miaoli", "社會處", "副處長", "https://www.miaoli.gov.tw/social_affairs/"],
  ["miaoli", "農業處", "副處長", "https://www.miaoli.gov.tw/agriculture/"],
  ["miaoli", "地政處", "副處長", "https://www.miaoli.gov.tw/land/"],
  ["miaoli", "工商發展處", "副處長", "https://www.miaoli.gov.tw/economic_development/"],
  ["miaoli", "勞工及青年發展處", "副處長", "https://www.miaoli.gov.tw/labor_youth/"],
  ["miaoli", "原住民族及族群發展處", "副處長", "https://cipa.miaoli.gov.tw/"],
  ["miaoli", "長期照護處", "副處長", "https://longcare.miaoli.gov.tw/"],
  ["miaoli", "行政處", "副處長", "https://www.miaoli.gov.tw/general_affairs/"],
  ["miaoli", "數位研考處", "副處長", "https://www.miaoli.gov.tw/digital_research/"],
  ["miaoli", "主計處", "副處長", "https://www.miaoli.gov.tw/accounting/"],
  ["miaoli", "政風處", "副處長", "https://www.miaoli.gov.tw/civil_service/"],
  ["miaoli", "警察局", "副局長", "https://www.mpb.gov.tw/"],
  ["miaoli", "消防局", "副局長", "https://www.mlfd.gov.tw/"],
  ["miaoli", "衛生局", "副局長", "https://www.mlshb.gov.tw/nc/"],
  // 宜蘭縣主要子站
  ["yilan", "民政處", "副處長", "https://civil.e-land.gov.tw/"],
  ["yilan", "工商旅遊處", "副處長", "https://tourism.e-land.gov.tw/"],
  ["yilan", "建設處", "副處長", "https://construction.e-land.gov.tw/"],
  ["yilan", "水利資源處", "副處長", "https://wrb.e-land.gov.tw/"],
  ["yilan", "交通處", "副處長", "https://traffic.e-land.gov.tw/"],
  ["yilan", "教育處", "副處長", "https://www.ilc.edu.tw/"],
  ["yilan", "農業處", "副處長", "https://agri.e-land.gov.tw/"],
  ["yilan", "社會處", "副處長", "https://sntroot.e-land.gov.tw/"],
  ["yilan", "勞工處", "副處長", "https://labor.e-land.gov.tw/"],
  ["yilan", "地政處", "副處長", "https://land.e-land.gov.tw/"],
  ["yilan", "警察局", "副局長", "https://www.ilcpb.gov.tw/"],
  ["yilan", "消防局", "副局長", "https://www.ilfd.gov.tw/"],
  ["yilan", "衛生局", "副局長", "https://www.ilshb.gov.tw/"],
  ["yilan", "環境保護局", "副局長", "https://www.ilepb.gov.tw/"],
  ["yilan", "文化局", "副局長", "https://www.ilccb.gov.tw/"],
  ["yilan", "財政稅務局", "副局長", "https://www.iltb.gov.tw/"],
  // 基隆市附屬局
  ["keelung", "警察局", "副局長", "https://www.klg.gov.tw/"],
  ["keelung", "消防局", "副局長", "https://www.klfd.klcg.gov.tw/"],
  ["keelung", "衛生局", "副局長", "https://www.klchb.klcg.gov.tw/"],
  ["keelung", "環境保護局", "副局長", "https://www.klepb.klcg.gov.tw/"],
  ["keelung", "稅務局", "副局長", "https://www.kltb.gov.tw/"],
  ["keelung", "文化觀光局", "副局長", "https://www.klccab.gov.tw/"],
  // 嘉義縣附屬局
  ["chiayi-county", "警察局", "副局長", "https://www.cypd.gov.tw/"],
  ["chiayi-county", "消防局", "副局長", "https://cyfd.cyhg.gov.tw/"],
  ["chiayi-county", "衛生局", "副局長", "https://cyshb.cyhg.gov.tw/"],
  ["chiayi-county", "環境保護局", "副局長", "https://epb.cyhg.gov.tw/"],
  ["chiayi-county", "文化觀光局", "副局長", "https://tbocc.cyhg.gov.tw/"],
  ["chiayi-county", "財政稅務局", "副局長", "https://cyhtax.cyhg.gov.tw/"],
];

// =============================================================================
// 2. HTML 清理、姓名／職稱正規化與人像萃取工具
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
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<input[^>]*>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
}

function stripTagsToLines(html: string): string {
  return cleanRawHtml(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h1|h2|h3|h4|h5|dt|dd|section|article)>/gi, "\n")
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
  "副局長",
  "副處長",
  "副主委",
  "副首長",
  "副主管",
  "首長簡介",
  "主管簡介",
  "處長簡介",
  "局長簡介",
  "首長介紹",
  "主管介紹",
  "主任秘書",
  "專門委員",
  "總工程司",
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
  "待補",
  "待派",
  "無",
  "代理",
  "兼代",
  "兼任",
  "現職",
  "現任",
  "職務",
  "職稱",
  "姓名",
  "簡介",
  "介紹",
  "簡歷",
  "學歷",
  "經歷",
  "考試",
  "電話",
  "分機",
  "傳真",
  "地址",
  "專線",
  "先生",
  "女士",
  "業務",
  "襄理",
  "綜理",
  "預留區域",
  "相關圖片",
  "回上一頁",
  "回最上面",
  "網站導覽",
  "聯絡方式",
  "聯絡電話",
  "業務職掌",
  "襄理局務",
  "襄理處務",
  "輔佐局長",
  "輔佐處長",
  "局務",
  "處務",
  "會務",
  "秘書",
  "視察",
  "督學",
  "技正",
  "科長",
  "課長",
  "股長",
  "主任",
  "專員",
  "室主任",
  "副局長室",
  "副處長室",
  "副主委室",
  "副首長室",
  "辦公室",
  "會客室",
  "新聞稿",
  "最新消息",
  "活動訊息",
  "公告資訊",
  "施政成果",
  "市府首頁",
  "縣府首頁",
  "機關介紹",
  "機關通訊",
  "關於我們",
  "單位通訊",
  "單位職稱",
  "單位主管",
  "局處主管",
  "主管業務",
  "主要學歷",
  "主要經歷",
  "考試資格",
  "最高學歷",
  "歷任職務",
  "本局",
  "本處",
  "本會",
  "本府",
  "臺北市",
  "新北市",
  "桃園市",
  "臺中市",
  "臺南市",
  "高雄市",
  "台北市",
  "台中市",
  "台南市",
  "臺灣",
  "台灣",
  "中華民國",
  "收合",
  "展開",
  "屏東獎",
]);

const COMPOUND_SURNAME_RE =
  /^(歐陽|司馬|上官|諸葛|皇甫|端木|令狐|公孫|慕容|夏侯|范姜|張簡|張廖|陳林|劉黃|高林|楊張|周游|張陳|林陳|陳吳|李陳)/;

// 常見中文複姓與一般姓氏檢查（防止一般 2-3 字中文詞彙誤判為人名）
const NON_NAME_WORDS_RE =
  /(局長|處長|主委|委員|秘書|科長|課長|主任|技正|專員|督學|視察|室|處|局|會|府|署|部|院|所|站|隊|班|組|課|科|股|中心|政府|大學|學院|中學|國小|國中|高中|信箱|簡介|介紹|專欄|電話|傳真|地址|學歷|經歷|考試|業務|職掌|組織|新聞|公告|服務|專區|聯絡|資訊|下載|查詢|申請|辦法|法規|條例|計畫|報告|統計|預算|決算|補助|採購|招標|宣導|活動|影音|相簿|導覽|首頁|上頁|下頁|友善|列印|分享|搜尋|關於|聯絡|交通|位置|停車|沿革|願景|目標|理念|大事|榮譽|廉政|政風|人事|會計|主計|財產|申報|公開|透明|開放|資料|隱私|安全|著作|版權|維護|更新|瀏覽|人次|日期|時間|星期|上午|下午|午休|先生|女士|博士|碩士|學士|畢業|通過|及格|特考|高考|普考|簡任|薦任|委任|公職|公務|人員|暫缺|懸缺|出缺|從缺|待補|空缺|由|兼|襄助|襄理|綜理|協助|督導|辦理|核稿|協調|推動|執行|規劃|管理|輔導|稽查|維護|建設|發展|行政|社會|教育|民政|財政|工務|交通|農業|衛生|環保|文化|地政|觀光|新聞|勞工|青年|原民|客家|體育|運動|資訊|數位|法制|法務|研考|消防|警察|稅務|財稅|港務|水利|都發|城鄉|海洋|捷運|水庫|兵役|毒防)$/;

// 僅排除確定非中文姓氏之功能字／語助詞，切勿誤殺真實姓氏（如曾、謝、關、康、連、向、高、安、簡、全、萬、范、金、石等）
const BAD_NAME_START_RE =
  /^(本|該|各|第|與|及|和|或|為|以|於|請|欲|因|故|但|而|且|並|亦|也|均|皆|詳|見|點|按|選|填|附|註|備|暫|懸|出|從|待|無|非|未|已|歷|副|總|如|若|把|被|讓|將|對|依|經|回|至|到|往|來|去|入|開|啟|停|設|置|辦|理|查|看|送|寄|轉|說|提|供|招|徵|募|頒|贈|獎|表|揚|敬|祝|歡|迎|感|配|合|遵|守|維|護|保|障|確|升|強|落|實|推|動|促|進|改|善|整|深|活|優|智|永|續|幸|福|宜|居|健|便|效|率|專|業|服|務|熱|忱|創|新|廉|能|清|誠|信)/;

function normalizeDeputyTitle(rawTitle: string, defaultDeputyTitle: string): string | null {
  const t = rawTitle.replace(/\s+/g, "").trim();
  if (!t) return null;
  // 嚴格限定一級機關副首長職稱（絕不含副總工程司、副分局長、副大隊長、副所長、副隊長、副主任）
  if (/(總工程司|分局長|大隊長|所長|隊長|秘書長|科長|課長|主任秘書|主秘|專門委員|技正|股長)/.test(t)) {
    return null;
  }
  if (/^(代理|兼代)?副(局長|處長|主任委員|主委|主計長|首長)$/.test(t)) {
    let out = t.replace(/副主委$/, "副主任委員");
    if (out.endsWith("副首長")) out = out.replace(/副首長$/, defaultDeputyTitle);
    return out;
  }
  if (/(?:局|處|委員會)(代理|兼代)?副(局長|處長|主任委員|主委)$/.test(t)) {
    const m = t.match(/(代理|兼代)?副(局長|處長|主任委員|主委)$/);
    if (m) return `${m[1] || ""}副${m[2]}`.replace(/副主委$/, "副主任委員");
  }
  return null;
}

function normalizeDeputyName(rawName: string): string | null {
  const name = rawName
    .replace(/\uFEFF/g, "")
    .replace(/[\s\u3000・•．.、／/]+/g, "")
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/(先生|女士|博士|代理|兼代|兼任)$/g, "")
    .trim();

  if (name.length < 2 || name.length > 4) return null;
  if (!/^[\u4e00-\u9fa5]{2,4}$/.test(name)) return null;
  if (name.length === 4 && !COMPOUND_SURNAME_RE.test(name)) return null;
  if (INVALID_NAMES.has(name)) return null;
  if (NON_NAME_WORDS_RE.test(name)) return null;
  if (BAD_NAME_START_RE.test(name)) return null;
  return name;
}

function isBadImageUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return true;
  if (/data:image/i.test(url)) return true;
  if (/@80x60|@100x|@60x/i.test(url)) return true;
  if (
    /(icon|logo|banner|btn|button|arrow|blank|spacer|egov|aplus|accessibility|accessability|qrcode|qr\.png|gototop|top\.png|line\.png|fb\.png|facebook|share_|youtube|twitter|rss|print|mail|home\.png|search|anim_|seagull|calendarpic|footer_|header_|bg_|background|title_|\.svg$|\.gif$)/i.test(
      url,
    )
  ) {
    return true;
  }
  return false;
}

function extractPortraitFromRegion(regionHtml: string, pageUrl: string): string {
  const matches = [...regionHtml.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)];
  const candidates: Array<{ url: string; score: number }> = [];
  for (const m of matches) {
    const tag = m[0];
    let src = resolveUrl(pageUrl, m[1]);
    if (!src) continue;
    if (/@\d+x\d+\.(jpg|jpeg|png)$/i.test(src)) {
      src = src.replace(/@\d+x\d+(\.(jpg|jpeg|png))$/i, "$1");
    }
    if (isBadImageUrl(src)) continue;
    let score = 1;
    if (/Deputy|副局長|副處長|副主委/i.test(src) || /alt=["'][^"']*(副局長|副處長|副主委|副首長|相片|照片|大頭照)/i.test(tag)) {
      score += 10;
    }
    if (/relpic|ckfile|userUpload|UploadPlugin|uploadimg|userfiles|media\/|MMO\/|chief|head|photo/i.test(src)) {
      score += 5;
    }
    if (/webarchive|pagebackimage|slider|carousel|ad_|news_/i.test(src)) {
      score -= 8;
    }
    if (score > 0) candidates.push({ url: src, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.url || "";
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
    if (
      /^(回上一頁|回最上面|回首頁|相關圖片|聯絡電話|辦公室電話|電話|傳真|地址|更新日期|瀏覽人次|點閱數|發布日期|首長的話|副局長的話|副處長的話|組織簡介|業務職掌)/.test(
        line,
      )
    ) {
      mode = "none";
      continue;
    }
    if (/^(主要|最高)?學歷[：:｜|]?/.test(line)) {
      mode = "edu";
      const rest = line.replace(/^(主要|最高)?學歷[：:｜|]?\s*/, "").trim();
      if (rest && rest.length > 2 && rest.length < 130) {
        for (const seg of rest.split(/[；;]|(?=\d+\.)/).map((s) => s.trim())) {
          const clean = seg.replace(/^\d+[.、)）]\s*/, "").trim();
          if (clean.length >= 3 && clean.length <= 100) education.push(clean);
        }
      }
      continue;
    }
    if (/^(主要|重要|重要)?(經|簡)歷[：:｜|]?/.test(line)) {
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
    if (/^(考試|證照|國家考試|考試資格|專長|榮譽|獲獎|任期|現任|現職|姓名|職稱)[：:｜|]/.test(line)) {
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

async function fetchHtmlSafe(
  url: string,
  timeoutMs = 10000,
): Promise<{ ok: boolean; url: string; html: string }> {
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { ok: false, url, html: "" };
    const ct = res.headers.get("content-type") || "";
    if (ct && !/html|text|xml/i.test(ct)) return { ok: false, url, html: "" };
    const text = await res.text();
    return { ok: true, url: res.url || url, html: decodeEntities(text) };
  } catch {
    return { ok: false, url, html: "" };
  }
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
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => run());
  await Promise.all(workers);
  return results;
}

// =============================================================================
// 3. 副首長專屬解析器（支援專屬簡介頁、多主管同頁區塊、機關通訊錄表格）
// =============================================================================

interface ParsedDeputy {
  name: string;
  title: string;
  education: string[];
  experience: string[];
  photoUrl: string;
  note?: string;
}

function parseDeputiesFromPage(
  html: string,
  pageUrl: string,
  defaultDeputyTitle: string,
  isDedicatedDeputyPage: boolean,
  primaryHeadNames: Set<string>,
): ParsedDeputy[] {
  const cleaned = cleanRawHtml(html);
  const results: ParsedDeputy[] = [];
  const seen = new Set<string>();

  const addDeputy = (
    rawName: string,
    rawTitle: string,
    edu: string[],
    exp: string[],
    photoUrl: string,
    note?: string,
  ) => {
    const title = normalizeDeputyTitle(rawTitle, defaultDeputyTitle);
    const name = normalizeDeputyName(rawName);
    if (!title || !name) return;
    if (primaryHeadNames.has(name)) return;
    if (seen.has(name)) return;
    seen.add(name);
    results.push({ name, title, education: edu, experience: exp, photoUrl, note });
  };

  // --- A. 結構化表格列（通訊錄／組織職掌／主管名錄） ---
  // 例如：| 副局長 | 曾純倩 | 07-3314626 | 或 | 副局長室 | 吳副局長明熙 |
  for (const rowMatch of cleaned.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const rowHtml = rowMatch[1];
    const cells = [...rowHtml.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
      stripTagsInline(c[1]),
    );
    if (cells.length < 2) continue;

    // --- A0. 北市府／各縣市「編號｜姓名｜(職稱)｜發布日期」列表表格（News.aspx?sms=7CAF6BD4D3E48630 等） ---
    // 若為副首長專頁（如「副首長簡介」「張副局長」），且表格行首為純數字編號、次欄為 2-4 字人名
    if (isDedicatedDeputyPage && /^\d{1,2}$/.test(cells[0])) {
      const candName = normalizeDeputyName(cells[1]);
      if (candName) {
        const maybeTitle =
          cells.length >= 3 ? normalizeDeputyTitle(cells[2], defaultDeputyTitle) : null;
        const rowImg = extractPortraitFromRegion(rowHtml, pageUrl);
        addDeputy(candName, maybeTitle || defaultDeputyTitle, [], [], rowImg);
        continue;
      }
    }

    // 偵測同列是否有「職稱=副局長/副處長/副主任委員」＋「姓名」
    for (let i = 0; i < cells.length; i += 1) {
      const cell = cells[i];
      // 模式 A1：單獨職稱欄 + 緊鄰姓名欄（左右皆檢查，支援「姓名｜職稱」如北市府與「職稱｜姓名」如高市府）
      const normTitle = normalizeDeputyTitle(cell, defaultDeputyTitle);
      if (normTitle) {
        const rightCand = i + 1 < cells.length ? normalizeDeputyName(cells[i + 1]) : null;
        const leftCand = i - 1 >= 0 ? normalizeDeputyName(cells[i - 1]) : null;
        const candName = rightCand || leftCand;
        if (candName) {
          const phone = cells.find((c) => /\d{2,4}[-－]\d{6,8}|分機\s*\d+|#\d+/.test(c));
          const rowImg = extractPortraitFromRegion(rowHtml, pageUrl);
          addDeputy(
            candName,
            normTitle,
            [],
            [],
            rowImg,
            phone ? `辦公室電話：${phone}` : undefined,
          );
          continue;
        }
      }
      // 模式 A2：倒裝稱謂如「吳副局長明熙」「陳副處長淑芬」
      const inv = cell.match(
        /([\u4e00-\u9fa5])(副局長|副處長|副主任委員|副主委)([\u4e00-\u9fa5]{1,2})(?=\s|$|[（(])/,
      );
      if (inv) {
        const fullName = `${inv[1]}${inv[3]}`;
        const phone = cells.find((c) => /\d{2,4}[-－]\d{6,8}|分機\s*\d+|#\d+/.test(c));
        const rowImg = extractPortraitFromRegion(rowHtml, pageUrl);
        addDeputy(
          fullName,
          inv[2],
          [],
          [],
          rowImg,
          phone ? `辦公室電話：${phone}` : undefined,
        );
      }
      // 模式 A3：同格「副局長：王大明」或「副處長 王大明」
      const inlineM = cell.match(
        /^(代理副?(?:局長|處長)|副(?:局長|處長|主任委員|主委))\s*[：:\s]\s*([\u4e00-\u9fa5]{2,4})(?:先生|女士)?$/,
      );
      if (inlineM) {
        const phone = cells.find((c) => /\d{2,4}[-－]\d{6,8}|分機\s*\d+|#\d+/.test(c));
        const rowImg = extractPortraitFromRegion(rowHtml, pageUrl);
        addDeputy(
          inlineM[2],
          inlineM[1],
          [],
          [],
          rowImg,
          phone ? `辦公室電話：${phone}` : undefined,
        );
      }
    }
  }

  // --- B. 專頁或同頁多區塊簡介（如臺北市副局長介紹、新竹縣主管簡介） ---
  // 先擷取文章主區域，避免側欄選單干擾
  let mainHtml = cleaned;
  for (const marker of [
    "area-essay",
    'data-type="content"',
    "cp_content",
    "page_content",
    "main_content",
    "article-content",
    "ct_content",
  ]) {
    const idx = cleaned.indexOf(marker);
    if (idx > 0) {
      mainHtml = cleaned.slice(Math.max(0, idx - 400), idx + 35000);
      break;
    }
  }
  const mainText = stripTagsToLines(mainHtml);

  // 模式 B1：多主管同頁（如新竹縣 `職稱：副處長 姓名：羅玉珠`、`副局長：XXX 學歷：...`）
  const blockMatches = [
    ...mainText.matchAll(
      /(?:^|\n)(?:職稱[：:｜|\s]*)?(?:[\u4e00-\u9fa5]{0,12}(?:局|處|委員會))?\s*(代理副?(?:局長|處長)|副(?:局長|處長|主任委員|主委))\s*(?:[：:｜|\s]+(?:姓名[：:｜|\s]*)?|\n\s*姓名[：:｜|\s]*)([\u4e00-\u9fa5]{2,4})(?:\s*(?:先生|女士))?(?=\s|\n|$|[|｜（(])/g,
    ),
  ];

  // 確保不是在「經歷：」之後誤抓到局長曾經擔任副局長的經歷！
  const firstExpIdx = mainText.search(/(?:^|\n)(?:主要|重要)?(?:經|簡)歷[：:｜|\s]/);

  for (let i = 0; i < blockMatches.length; i += 1) {
    const m = blockMatches[i];
    const startIdx = m.index ?? 0;
    const prevContext = mainText.slice(Math.max(0, startIdx - 120), startIdx);
    // 若緊接在「經歷」清單項目內（例如「1. 臺北市政府民政局副局長」），跳過
    if (/(?:^|\n)\d+[.、)）]\s*$/.test(prevContext.slice(-15))) continue;
    if (!isDedicatedDeputyPage && firstExpIdx > 0 && startIdx > firstExpIdx) {
      // 檢查前文 200 字內是否已經開始新的主管區塊（出現「職稱：」或「姓名：」）
      const before200 = mainText.slice(Math.max(0, startIdx - 120), startIdx + 30);
      if (!/職稱[：:]|姓名[：:]/.test(before200)) continue;
    }

    const endIdx =
      i + 1 < blockMatches.length
        ? Math.min(startIdx + 1800, blockMatches[i + 1].index ?? startIdx + 1800)
        : Math.min(mainText.length, startIdx + 1800);
    const segmentText = mainText.slice(startIdx, endIdx);
    const { education, experience } = extractEducationAndExperience(segmentText);

    // 找出該副首長姓名在 HTML 中的鄰近圖片
    const nameStr = normalizeDeputyName(m[2]);
    let segPhoto = "";
    if (nameStr) {
      const nameHtmlIdx = mainHtml.indexOf(nameStr);
      if (nameHtmlIdx > 0) {
        const nearHtml = mainHtml.slice(
          Math.max(0, nameHtmlIdx - 1200),
          Math.min(mainHtml.length, nameHtmlIdx + 1500),
        );
        segPhoto = extractPortraitFromRegion(nearHtml, pageUrl);
      }
      if (!segPhoto && isDedicatedDeputyPage && blockMatches.length === 1) {
        segPhoto = extractPortraitFromRegion(mainHtml, pageUrl);
      }
    }

    addDeputy(m[2], m[1], education, experience, segPhoto);
  }

  // 模式 B2：副首長專頁但頁面上只有「姓名：XXX」而沒再重複寫「副局長：」
  if (isDedicatedDeputyPage && results.length === 0) {
    const headerSlice = firstExpIdx > 80 ? mainText.slice(0, firstExpIdx) : mainText.slice(0, 1200);
    const nameMatch = headerSlice.match(/(?:姓\s*名)\s*[：:｜|]\s*([\u4e00-\u9fa5]{2,4})(?:\s*(?:先生|女士))?/);
    if (nameMatch) {
      const { education, experience } = extractEducationAndExperience(mainText);
      const photo = extractPortraitFromRegion(mainHtml, pageUrl);
      addDeputy(nameMatch[1], defaultDeputyTitle, education, experience, photo);
    } else {
      // 偵測「張副局長XX」或「副局長 XXX」於專頁開頭
      const invHeader = headerSlice.match(
        /([\u4e00-\u9fa5])(副局長|副處長|副主任委員|副主委)([\u4e00-\u9fa5]{1,2})(?=\s|\n|$|[（(])/,
      );
      if (invHeader) {
        const { education, experience } = extractEducationAndExperience(mainText);
        const photo = extractPortraitFromRegion(mainHtml, pageUrl);
        addDeputy(
          `${invHeader[1]}${invHeader[3]}`,
          invHeader[2],
          education,
          experience,
          photo,
        );
      }
    }
  }

  // 若專頁上有多個區塊且第一筆尚未取到學經歷，補做整頁單人學經歷
  if (isDedicatedDeputyPage && results.length === 1 && results[0].education.length === 0 && results[0].experience.length === 0) {
    const { education, experience } = extractEducationAndExperience(mainText);
    results[0].education = education;
    results[0].experience = experience;
    if (!results[0].photoUrl) {
      results[0].photoUrl = extractPortraitFromRegion(mainHtml, pageUrl);
    }
  }

  // 若表格式抓取但尚未抓到頁中獨立副首長倒裝稱謂（例如「吳副局長明熙」出現在 <p>/<div>）
  if (results.length === 0) {
    const headerSlice = firstExpIdx > 80 && !isDedicatedDeputyPage ? mainText.slice(0, firstExpIdx) : mainText;
    for (const inv of headerSlice.matchAll(
      /([\u4e00-\u9fa5])(副局長|副處長|副主任委員|副主委)([\u4e00-\u9fa5]{1,2})(?=\s|\n|$|[（(0-9])/g,
    )) {
      addDeputy(`${inv[1]}${inv[3]}`, inv[2], [], [], "");
    }
  }

  return results;
}

// =============================================================================
// 4. 策略一：高雄市政府人事處官方主管名錄（全 32 一級局處副首長）
// =============================================================================

const KAOHSIUNG_MANAGER2_BUREAUS: Array<[string, string]> = [
  ["行政暨國際處", "397410000A"],
  ["民政局", "397020000A"],
  ["財政局", "397030000D"],
  ["教育局", "397040000E"],
  ["經濟發展局", "397170000G"],
  ["海洋局", "397390000A"],
  ["農業局", "397270000G"],
  ["觀光局", "397380000H"],
  ["都市發展局", "397360000G"],
  ["工務局", "397110000G"],
  ["水利局", "397250000G"],
  ["社會局", "397120000J"],
  ["勞工局", "397240000J"],
  ["警察局", "397130000C"],
  ["消防局", "397320000A"],
  ["衛生局", "397140000I"],
  ["環境保護局", "397150000I"],
  ["捷運工程局", "397370000H"],
  ["文化局", "397330000E"],
  ["交通局", "397290000H"],
  ["法制局", "397310000A"],
  ["地政局", "397160000A"],
  ["新聞局", "397180000E"],
  ["毒品防制局", "397400000I"],
  ["運動發展局", "397420000E"],
  ["青年局", "397430000A"],
  ["研究發展考核委員會", "397220000A"],
  ["原住民事務委員會", "397340000A"],
  ["客家事務委員會", "397350000A"],
  ["主計處", "397200000A"],
  ["人事處", "397210000A"],
  ["政風處", "397230000A"],
];

async function scrapeKaohsiungManagerDirectory(
  existingPrimaryByBureau: Map<string, Set<string>>,
): Promise<DeputyBureauLeader[]> {
  console.log("  [策略一・高雄市] 解析高雄市政府人事處官方主管名錄 kpdforum.kcg.gov.tw/Manager2/（32 一級局處）...");
  const agencyLinks = KAOHSIUNG_MANAGER2_BUREAUS.map(([bureauName, id]) => ({
    bureauName,
    url: `https://kpdforum.kcg.gov.tw/Manager2/Gov_Info.aspx?ID=${id}`,
  }));

  const all: DeputyBureauLeader[] = [];
  await mapWithConcurrency(agencyLinks, 2, async ({ bureauName, url }) => {
    let page = await fetchHtmlSafe(url, 14000);
    if (!page.ok) page = await fetchHtmlSafe(url, 16000);
    if (!page.ok) page = await fetchHtmlSafe(url, 18000);
    if (!page.ok) return;

    // 只解析第一個資料表格（class='t01' 或含「單位職稱」欄頭之 <table>），避免把外層版面表或二級所屬機關併入！
    const dataTableMatch =
      page.html.match(/<table[^>]*class=['"]t01['"][^>]*>[\s\S]*?<\/table>/i) ??
      page.html.match(/<table[^>]*>(?:(?!<\/table>)[\s\S])*?單位職稱[\s\S]*?<\/table>/i);
    const scopeHtml = dataTableMatch ? dataTableMatch[0] : "";
    if (!scopeHtml) return;
    const defaultDep = bureauName.endsWith("委員會")
      ? "副主任委員"
      : bureauName.endsWith("處")
        ? "副處長"
        : "副局長";
    const primaries = existingPrimaryByBureau.get(`kaohsiung:${bureauName}`) ?? new Set<string>();

    for (const rowMatch of scopeHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const cells = [...rowMatch[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        stripTagsInline(c[1]),
      );
      if (cells.length < 2) continue;
      const [rawTitle, rawName, phone, duty] = cells;
      const title = normalizeDeputyTitle(rawTitle, defaultDep);
      const name = normalizeDeputyName(rawName);
      if (!title || !name || primaries.has(name)) continue;
      const notes = [phone ? `辦公室電話：${phone}` : "", duty ? `主管業務：${duty}` : ""]
        .filter(Boolean)
        .join("｜");
      all.push({
        citySlug: "kaohsiung",
        bureauName,
        name,
        title,
        party: "無黨籍",
        education: [],
        experience: duty ? [`現任高雄市政府${bureauName}${title}（${duty}）`] : [],
        remotePhotoUrl: "",
        officialSourceUrl: url,
        note: notes || undefined,
      });
    }
  });

  console.log(`    ✓ 高雄市人事處名錄共解析 ${all.length} 位副首長`);
  return all;
}

// =============================================================================
// 5. 策略二／三：全臺 22 縣市一級局處子站 2 層副首長探勘引擎
// =============================================================================

function discoverCandidateLinks(
  html: string,
  baseUrl: string,
): Array<{ url: string; label: string; isDedicatedDeputy: boolean; priority: number }> {
  const cleaned = cleanRawHtml(html);
  const baseHost = (() => {
    try {
      return new URL(baseUrl).hostname;
    } catch {
      return "";
    }
  })();

  const found: Array<{ url: string; label: string; isDedicatedDeputy: boolean; priority: number }> = [];
  const seen = new Set<string>();

  for (const m of cleaned.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = stripTagsInline(m[2]);
    if (!label || label.length > 26) continue;
    if (
      /歷任|信箱|活動|新聞|公告|法規|下載|徵才|施政|招標|採購|預算|決算|統計|補助|廉政|反詐|粉絲|Facebook|YouTube|Line|區公所|戶政|衛生所|學校|分局長|大隊長|科長|課長|主任秘書/.test(
        label,
      )
    ) {
      continue;
    }

    const url = resolveUrl(baseUrl, m[1]);
    if (!url || seen.has(url)) continue;
    try {
      const uObj = new URL(url);
      if (baseHost && uObj.hostname !== baseHost && !uObj.hostname.endsWith(baseHost.split(".").slice(-3).join("."))) {
        continue;
      }
      if (/\.(pdf|doc|docx|xls|xlsx|ods|odt|zip|rar|jpg|png|mp4)$/i.test(uObj.pathname)) {
        continue;
      }
    } catch {
      continue;
    }

    let priority = 0;
    let isDedicatedDeputy = false;

    // 最高優先：明確副首長介紹頁
    if (/^(代理)?(副局長|副處長|副主任委員|副主委|副首長|副主管)(簡介|介紹|簡歷|專區|專欄)?$/.test(label)) {
      priority = 100;
      isDedicatedDeputy = true;
    } else if (/^[\u4e00-\u9fa5](副局長|副處長|副主委)/.test(label) || /(副局長|副處長|副主委|副首長)(簡介|介紹|簡歷)/.test(label)) {
      priority = 95;
      isDedicatedDeputy = true;
    } else if (/首長及副首長|正副首長|主管介紹|主管簡介|局處主管|單位主管/.test(label)) {
      priority = 80;
    } else if (/^(首長簡介|首長介紹|首長專區|機關介紹|機關簡介|本局簡介|本處簡介|機關通訊錄|各科室聯絡方式|單位通訊|業務職掌及聯絡電話|聯絡電話)$/.test(label)) {
      priority = 70;
    } else if (/^(關於我們|關於本局|關於本處|組織架構)$/.test(label)) {
      priority = 40;
    }

    if (priority > 0) {
      seen.add(url);
      found.push({ url, label, isDedicatedDeputy, priority });
    }
  }

  found.sort((a, b) => b.priority - a.priority);
  return found.slice(0, 6);
}

async function crawlBureauForDeputies(
  target: BureauCrawlTarget,
  primaryHeadNames: Set<string>,
): Promise<DeputyBureauLeader[]> {
  const collected: DeputyBureauLeader[] = [];
  const seenNames = new Set<string>();
  const visitedUrls = new Set<string>();

  const pushParsed = (items: ParsedDeputy[], sourceUrl: string) => {
    for (const p of items) {
      if (primaryHeadNames.has(p.name)) continue;
      const existing = collected.find((c) => c.name === p.name);
      if (existing) {
        // 若已有該副首長，用更豐富的學經歷或照片補齊
        if (!existing.remotePhotoUrl && p.photoUrl) existing.remotePhotoUrl = p.photoUrl;
        if (existing.education.length === 0 && p.education.length > 0) existing.education = p.education;
        if (existing.experience.length === 0 && p.experience.length > 0) existing.experience = p.experience;
        continue;
      }
      if (seenNames.has(p.name)) continue;
      seenNames.add(p.name);
      collected.push({
        citySlug: target.citySlug,
        bureauName: target.bureauName,
        name: p.name,
        title: p.title,
        party: "無黨籍",
        education: p.education,
        experience: p.experience,
        remotePhotoUrl: p.photoUrl,
        officialSourceUrl: sourceUrl,
        note: p.note,
      });
    }
  };

  // Hop 1：造訪首頁與既有首長頁，收集內嵌副首長並探索第 2 層連結
  const hop2Queue: Array<{ url: string; label: string; isDedicatedDeputy: boolean; priority: number }> = [];
  const hop2Seen = new Set<string>();

  for (const seedUrl of target.urls.slice(0, 2)) {
    if (visitedUrls.has(seedUrl)) continue;
    visitedUrls.add(seedUrl);
    const page = await fetchHtmlSafe(seedUrl, 9000);
    if (!page.ok) continue;

    // 檢查本頁是否已直接含副首長區塊（如新竹縣、金門縣、屏東縣同頁多主管）
    const inlineDeps = parseDeputiesFromPage(
      page.html,
      page.url,
      target.defaultDeputyTitle,
      false,
      primaryHeadNames,
    );
    pushParsed(inlineDeps, page.url);

    // 收集子選單連結
    const links = discoverCandidateLinks(page.html, page.url);
    for (const lk of links) {
      if (visitedUrls.has(lk.url) || hop2Seen.has(lk.url)) continue;
      hop2Seen.add(lk.url);
      hop2Queue.push(lk);
    }
  }

  hop2Queue.sort((a, b) => b.priority - a.priority);

  // 輔助：僅從「編號｜姓名」表格內擷取副首長個人詳情頁連結（避免誤抓側欄／頁尾的 News_Content.aspx 公告連結）
  // 同時支援北市府「首長介紹」無職稱欄之多人列表（如警察局 1 局長＋3 副局長），進入個人頁後再驗證是否確實為副首長！
  const extractDeputyTableProfileLinks = (
    pageHtml: string,
    pageUrl: string,
    isDedicatedDeputy: boolean,
  ): Array<{ url: string; name: string; title: string; confirmedDeputy: boolean }> => {
    const out: Array<{ url: string; name: string; title: string; confirmedDeputy: boolean }> = [];
    const cleaned = cleanRawHtml(pageHtml);
    for (const tblMatch of cleaned.matchAll(/<table[^>]*>[\s\S]*?<\/table>/gi)) {
      const tbl = tblMatch[0];
      if (!/姓名/.test(tbl)) continue;
      const rows = [...tbl.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
      const dataRows = rows.filter((rm) => /<td/i.test(rm[1]));
      const isMultiLeaderList = !isDedicatedDeputy && dataRows.length >= 2 && dataRows.length <= 8;
      for (const rowMatch of dataRows) {
        const row = rowMatch[1];
        const cells = [...row.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
          stripTagsInline(c[1]),
        );
        if (cells.length < 2) continue;
        const rowTitle = cells
          .map((c) => normalizeDeputyTitle(c, target.defaultDeputyTitle))
          .find(Boolean);
        if (!isDedicatedDeputy && !rowTitle && !isMultiLeaderList) continue;
        const linkMatch = row.match(/<a[^>]+href=["']([^"']*(?:News_Content(?:_Leader)?|cp)\.aspx[^"']*)["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch) continue;
        const pName = normalizeDeputyName(stripTagsInline(linkMatch[2]));
        if (!pName || primaryHeadNames.has(pName)) continue;
        const profileUrl = resolveUrl(pageUrl, linkMatch[1]);
        if (profileUrl) {
          out.push({
            url: profileUrl,
            name: pName,
            title: rowTitle || target.defaultDeputyTitle,
            confirmedDeputy: isDedicatedDeputy || Boolean(rowTitle),
          });
        }
      }
    }
    return out;
  };

  // Hop 2：造訪前 5 個最高優先度候選頁（並對 Content_List / 機關介紹 類目錄頁再往下探一層副首長子頁）
  const hop3Queue: Array<{
    url: string;
    label: string;
    isDedicatedDeputy: boolean;
    forcedName?: string;
    forcedTitle?: string;
  }> = [];
  for (const lk of hop2Queue.slice(0, 5)) {
    if (visitedUrls.has(lk.url)) continue;
    visitedUrls.add(lk.url);
    const sub = await fetchHtmlSafe(lk.url, 9000);
    if (!sub.ok) continue;

    const parsed = parseDeputiesFromPage(
      sub.html,
      sub.url,
      target.defaultDeputyTitle,
      lk.isDedicatedDeputy,
      primaryHeadNames,
    );
    pushParsed(parsed, sub.url);

    // 僅從「編號｜姓名」表格中提取候選副首長個人詳情頁連結（已確認為副首長者補齊大頭照與學經歷；未確認者進頁驗證職稱）
    for (const pl of extractDeputyTableProfileLinks(sub.html, sub.url, lk.isDedicatedDeputy)) {
      if (!visitedUrls.has(pl.url) && !hop3Queue.some((q) => q.url === pl.url)) {
        hop3Queue.push({
          url: pl.url,
          label: pl.name,
          isDedicatedDeputy: pl.confirmedDeputy,
          forcedName: pl.confirmedDeputy ? pl.name : undefined,
          forcedTitle: pl.confirmedDeputy ? pl.title : undefined,
        });
      }
    }

    // 若此頁是目錄頁（例如「首長及副首長介紹」「機關介紹」「機關簡介」），收集其下的明確副首長專頁（例如「張副局長」「副局長簡介」）
    if (!lk.isDedicatedDeputy) {
      const childLinks = discoverCandidateLinks(sub.html, sub.url).filter(
        (c) => c.isDedicatedDeputy && !visitedUrls.has(c.url),
      );
      for (const cl of childLinks) {
        if (!hop3Queue.some((q) => q.url === cl.url)) {
          hop3Queue.push({ url: cl.url, label: cl.label, isDedicatedDeputy: true });
        }
      }
    }
  }

  // Hop 3：抓取明確副首長專頁或多人列表個人詳情頁
  for (const lk of hop3Queue.slice(0, 8)) {
    if (visitedUrls.has(lk.url)) continue;
    visitedUrls.add(lk.url);
    const leaf = await fetchHtmlSafe(lk.url, 9000);
    if (!leaf.ok) continue;
    const parsed = parseDeputiesFromPage(
      leaf.html,
      leaf.url,
      lk.forcedTitle || target.defaultDeputyTitle,
      lk.isDedicatedDeputy,
      primaryHeadNames,
    );
    if (parsed.length > 0) {
      pushParsed(parsed, leaf.url);
    } else if (lk.forcedName) {
      const leafText = stripTagsToLines(leaf.html);
      const { education, experience } = extractEducationAndExperience(leafText);
      const photoUrl = extractPortraitFromRegion(cleanRawHtml(leaf.html), leaf.url);
      pushParsed(
        [
          {
            name: lk.forcedName,
            title: lk.forcedTitle || target.defaultDeputyTitle,
            education,
            experience,
            photoUrl,
          },
        ],
        leaf.url,
      );
    } else if (!lk.isDedicatedDeputy) {
      // 未確認職稱之個人頁（例如北市府警察局首長介紹第 2-4 筆）：僅在經歷之前出現「副局長／副處長／副主任委員」時收錄
      const leafText = stripTagsToLines(leaf.html);
      const expIdx = leafText.search(/(?:^|\n)(?:主要|重要)?(?:經|簡)歷[：:｜|\s]/);
      const headSlice = expIdx > 60 ? leafText.slice(0, expIdx) : leafText.slice(0, 800);
      const titleMatch = headSlice.match(/(代理副?(?:局長|處長)|副(?:局長|處長|主任委員|主委))/);
      const candName = normalizeDeputyName(lk.label);
      if (titleMatch && candName) {
        const { education, experience } = extractEducationAndExperience(leafText);
        const photoUrl = extractPortraitFromRegion(cleanRawHtml(leaf.html), leaf.url);
        pushParsed(
          [
            {
              name: candName,
              title: titleMatch[1],
              education,
              experience,
              photoUrl,
            },
          ],
          leaf.url,
        );
      }
    }

    // 若 Hop 3 仍是「編號｜姓名」列表頁（例如 財政局 -> 首長及副首長介紹 -> 張副局長 -> News.aspx），再跟進表格內的個人詳情頁取大頭照與學經歷
    if (lk.isDedicatedDeputy) {
      for (const pl of extractDeputyTableProfileLinks(leaf.html, leaf.url, true)) {
        if (visitedUrls.has(pl.url)) continue;
        visitedUrls.add(pl.url);
        const prof = await fetchHtmlSafe(pl.url, 9000);
        if (!prof.ok) continue;
        const profText = stripTagsToLines(prof.html);
        const { education, experience } = extractEducationAndExperience(profText);
        const photoUrl = extractPortraitFromRegion(cleanRawHtml(prof.html), prof.url);
        pushParsed(
          [
            {
              name: pl.name,
              title: pl.title,
              education,
              experience,
              photoUrl,
            },
          ],
          prof.url,
        );
      }
    }
  }

  // 單一局處最多保留 3 位副首長（直轄市大型局處最多 2–3 位副局長），避免誤抓過多非副首長名單
  return collected.slice(0, 3);
}

// =============================================================================
// 6. 主流程：載入既有快取 → 併發探勘全臺 22 縣市 → 去重輸出
// =============================================================================

async function main() {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  console.log("🚀 開始執行全臺 22 縣市一級局處副首長專項補齊抓取...\n");

  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  const existingCacheFiles = [
    "local-bureau-heads.json",
    "five-metros-bureau-heads.json",
    "batch1-counties-bureau-heads.json",
    "batch2-counties-bureau-heads.json",
    "batch3-counties-bureau-heads.json",
  ];

  const existingLeaders: ExistingCacheLeader[] = [];
  for (const fname of existingCacheFiles) {
    const fpath = path.join(cacheDir, fname);
    if (!fs.existsSync(fpath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(fpath, "utf8"));
      if (Array.isArray(parsed.bureauLeaders)) {
        existingLeaders.push(...parsed.bureauLeaders);
      }
    } catch {
      // ignore
    }
  }

  const existingPrimaryByBureau = new Map<string, Set<string>>();
  const existingAllKeys = new Set<string>();
  const existingCityNameKeys = new Set<string>();
  const targetMap = new Map<string, BureauCrawlTarget>();

  const registerTarget = (
    citySlug: string,
    bureauName: string,
    defaultDeputyTitle: string,
    url: string,
  ) => {
    if (!url || !/^https?:\/\//i.test(url)) return;
    // 排除無法探勘子站之縣府總站首頁（除非是獨立局處路徑如 chcg.gov.tw/DTO/ 或 pthg.gov.tw/plan* 或 miaoli.gov.tw/* 或 penghu.gov.tw/*）
    const key = `${citySlug}:${bureauName}`;
    const existing = targetMap.get(key) ?? {
      citySlug,
      bureauName,
      defaultDeputyTitle,
      urls: [],
    };
    try {
      const uObj = new URL(url);
      const isGenericPortalRoot =
        /^www\.(gov\.taipei|yunlin\.gov\.tw|hl\.gov\.tw|taitung\.gov\.tw|e-land\.gov\.tw|klcg\.gov\.tw|nantou\.gov\.tw|matsu\.gov\.tw)$/i.test(
          uObj.hostname,
        );
      if (!isGenericPortalRoot) {
        // 先放局處根路徑（若是 sub-path CMS 如 chcg.gov.tw/DTO/civil/ 或 penghu.gov.tw/civil/ 保留前兩段）
        const pathSegs = uObj.pathname.split("/").filter(Boolean);
        let rootUrl = uObj.origin + "/";
        if (
          /^(www\.chcg\.gov\.tw|www\.pthg\.gov\.tw|www\.penghu\.gov\.tw|www\.miaoli\.gov\.tw|web\.tainan\.gov\.tw)$/i.test(
            uObj.hostname,
          ) &&
          pathSegs.length >= 1
        ) {
          const depth = uObj.hostname === "www.chcg.gov.tw" ? 2 : 1;
          rootUrl = `${uObj.origin}/${pathSegs.slice(0, depth).join("/")}/`;
        }
        if (!existing.urls.includes(rootUrl)) existing.urls.push(rootUrl);
        if (url !== rootUrl && !existing.urls.includes(url)) existing.urls.push(url);
      }
    } catch {
      // ignore invalid url
    }
    targetMap.set(key, existing);
  };

  for (const item of existingLeaders) {
    const bKey = `${item.citySlug}:${item.bureauName}`;
    existingAllKeys.add(`${bKey}:${item.name}`);
    existingCityNameKeys.add(`${item.citySlug}:${item.name}`);
    if (!item.title.includes("副")) {
      const set = existingPrimaryByBureau.get(bKey) ?? new Set<string>();
      set.add(item.name);
      existingPrimaryByBureau.set(bKey, set);
    }
    const defaultDep = item.bureauName.endsWith("委員會")
      ? "副主任委員"
      : item.bureauName.endsWith("處")
        ? "副處長"
        : "副局長";
    if (item.officialSourceUrl) {
      registerTarget(item.citySlug, item.bureauName, defaultDep, item.officialSourceUrl);
    }
  }

  // 註冊臺北市全 31 個一級局處網站
  for (const [bName, depTitle, url] of TAIPEI_BUREAU_URLS) {
    registerTarget("taipei", bName, depTitle, url);
  }
  // 註冊苗栗／宜蘭／基隆／嘉義縣補充子站
  for (const [slug, bName, depTitle, url] of EXTRA_COUNTY_SUBSITES) {
    registerTarget(slug, bName, depTitle, url);
  }

  // 基隆市自動從本府各處網站索引頁載入各處網址
  try {
    const klList = await fetchHtmlSafe("https://www.klcg.gov.tw/tw/klcg1/3225.html", 9000);
    if (klList.ok) {
      for (const m of klList.html.matchAll(/<a[^>]+href=["'](https?:\/\/[^"']*klcg\.gov\.tw[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const bName = stripTagsInline(m[2]).replace(/^基隆市政府/, "").trim();
        if (/(處|局)$/.test(bName) && bName.length <= 10) {
          const depTitle = bName.endsWith("處") ? "副處長" : "副局長";
          registerTarget("keelung", bName, depTitle, m[1]);
        }
      }
    }
  } catch {
    // ignore
  }

  // 1. 先執行高雄市人事處官方主管名錄（全 32 一級局處副首長）
  const khhDirDeputies = await scrapeKaohsiungManagerDirectory(existingPrimaryByBureau);

  // 2. 執行全臺 22 縣市局處子站併發探勘（高雄市同步補抓子站學經歷與大頭照！）
  const allTargets = [...targetMap.values()].filter((t) => t.urls.length > 0);
  console.log(`\n  [策略二／三・全臺 22 縣市] 開始併發探勘 ${allTargets.length} 個一級局處官網副首長頁面...`);

  const crawledResults = await mapWithConcurrency(allTargets, 22, async (target) => {
    const primaries =
      existingPrimaryByBureau.get(`${target.citySlug}:${target.bureauName}`) ?? new Set<string>();
    return crawlBureauForDeputies(target, primaries);
  });

  // 3. 合併結果（優先保留含照片／學經歷之子站資料，並以高雄官方名錄為主骨幹）
  const merged = new Map<string, DeputyBureauLeader>();

  const upsertDeputy = (d: DeputyBureauLeader) => {
    const bKey = `${d.citySlug}:${d.bureauName}`;
    if (existingAllKeys.has(`${bKey}:${d.name}`)) return; // 已存在於既有 5 份快取中
    if (existingPrimaryByBureau.get(bKey)?.has(d.name)) return; // 絕不與本局正首長重複
    if (existingCityNameKeys.has(`${d.citySlug}:${d.name}`)) return; // 同縣市已存在同名正／副首長

    const mKey = `${d.citySlug}:${d.name}`;
    const prev = merged.get(mKey);
    if (!prev) {
      merged.set(mKey, d);
    } else {
      if (!prev.remotePhotoUrl && d.remotePhotoUrl) prev.remotePhotoUrl = d.remotePhotoUrl;
      if (prev.education.length === 0 && d.education.length > 0) prev.education = d.education;
      if (prev.experience.length === 0 && d.experience.length > 0) prev.experience = d.experience;
      if (!prev.note && d.note) prev.note = d.note;
    }
  };

  for (const d of khhDirDeputies) upsertDeputy(d);
  for (const list of crawledResults) {
    for (const d of list) upsertDeputy(d);
  }

  // 宜蘭縣官網總表（e-land.gov.tw/cp.aspx?n=2704）若出現具名副處長（如 社會處 副處長 崔明嵩(代)）一併解析
  const ylDir = await fetchHtmlSafe("https://www.e-land.gov.tw/cp.aspx?n=2704", 9000);
  if (ylDir.ok) {
    const ylText = stripTagsToLines(ylDir.html);
    for (const m of ylText.matchAll(
      /([\u4e00-\u9fa5]{2,8}(?:處|局))\s+(副處長|副局長)\s+([\u4e00-\u9fa5]{2,4})(?:\(代\)|（代）)?/g,
    )) {
      const name = normalizeDeputyName(m[3]);
      if (name) {
        upsertDeputy({
          citySlug: "yilan",
          bureauName: m[1],
          name,
          title: m[0].includes("代") ? `代理${m[2]}` : m[2],
          party: "無黨籍",
          education: [],
          experience: [],
          remotePhotoUrl: "",
          officialSourceUrl: "https://www.e-land.gov.tw/cp.aspx?n=2704",
        });
      }
    }
  }

  const finalList = [...merged.values()].sort((a, b) =>
    `${a.citySlug}:${a.bureauName}:${a.name}`.localeCompare(
      `${b.citySlug}:${b.bureauName}:${b.name}`,
      "zh-Hant",
    ),
  );

  fs.mkdirSync(cacheDir, { recursive: true });
  const outPath = path.join(cacheDir, "local-bureau-deputies.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        scrapedAt: new Date().toISOString(),
        batch: "nationwide-22-counties-deputy-heads",
        bureauLeaders: finalList,
        execOverrides: [],
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("\n✅ 全臺 22 縣市副首長專項抓取完成，各縣市新增統計如下：");
  const byCity = new Map<string, DeputyBureauLeader[]>();
  for (const d of finalList) {
    const arr = byCity.get(d.citySlug) ?? [];
    arr.push(d);
    byCity.set(d.citySlug, arr);
  }
  for (const [slug, rows] of [...byCity.entries()].sort((a, b) => b[1].length - a[1].length)) {
    const bureaus = new Set(rows.map((r) => r.bureauName)).size;
    const photos = rows.filter((r) => r.remotePhotoUrl).length;
    console.log(
      `  - ${slug.padEnd(14)}：+${rows.length} 位副首長（涵蓋 ${bureaus} 局處）、人像 URL ${photos}`,
    );
  }
  console.log(`  總計新增：${finalList.length} 位副首長 -> ${outPath}`);
}

main().catch((err) => {
  console.error("❌ 副首長專項抓取失敗：", err);
  process.exit(1);
});
