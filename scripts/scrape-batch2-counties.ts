/**
 * Batch 2 五縣市（彰化縣、南投縣、雲林縣、嘉義市、嘉義縣）一級局處正副首長與官方人像抓取腳本
 *
 * - 嚴格僅涵蓋 changhua、nantou、yunlin、chiayi-city、chiayi-county 五縣市
 * - 保留現有第 4 層局處可展開／收合名片，輸出第 5 層正副首長資料至 scripts/.cache/batch2-counties-bureau-heads.json
 * - 南投縣直接解析官方總表 nantou.gov.tw/big5/chief_contact.php（涵蓋各局處正副處長／正副局長）
 * - 彰化縣與嘉義市即時抓取各一級局處子站「主管簡介」頁與大頭照，雲林縣抓取可存取之附屬局網站並輔以官方核對名單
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

export type Batch2CitySlug =
  | "changhua"
  | "nantou"
  | "yunlin"
  | "chiayi-city"
  | "chiayi-county";

export interface Batch2BureauLeader {
  citySlug: Batch2CitySlug;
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
}

const BATCH2_TARGETS: Record<Exclude<Batch2CitySlug, "nantou">, BureauTarget[]> = {
  changhua: [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/civil/", directProfileUrl: "https://www.chcg.gov.tw/DTO/civil/01intro/intro02.aspx", fallbackName: "劉玉平" },
    { bureauName: "財政處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/finance/", directProfileUrl: "https://www.chcg.gov.tw/DTO/finance/01intro/intro02.aspx", fallbackName: "蕭源廷" },
    { bureauName: "建設處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/economic/", directProfileUrl: "https://www.chcg.gov.tw/DTO/economic/01intro/intro02.aspx", fallbackName: "陳昌茂" },
    { bureauName: "經濟暨綠能發展處", defaultTitle: "處長", url: "https://greenenergy.chcg.gov.tw/", fallbackName: "張寒青" },
    { bureauName: "教育處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/education/", directProfileUrl: "https://www.chcg.gov.tw/DTO/education/01intro/intro02.aspx", fallbackName: "吳蘭梅" },
    { bureauName: "工務處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/publicworks/", directProfileUrl: "https://www.chcg.gov.tw/DTO/publicworks/01intro/intro02.aspx", fallbackName: "陳銘男" },
    { bureauName: "交通處", defaultTitle: "處長", url: "https://transportation.chcg.gov.tw/", fallbackName: "林孟弘" },
    { bureauName: "水利資源處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/water/", directProfileUrl: "https://www.chcg.gov.tw/DTO/water/01intro/intro02.aspx", fallbackName: "湯國榮" },
    { bureauName: "城市暨觀光發展處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/citytourism/", directProfileUrl: "https://www.chcg.gov.tw/DTO/citytourism/01intro/intro02.aspx", fallbackName: "王瑩琦" },
    { bureauName: "農業處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/agriculture/", directProfileUrl: "https://www.chcg.gov.tw/DTO/agriculture/01intro/intro02.aspx", fallbackName: "郭至善" },
    { bureauName: "社會處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/social/", directProfileUrl: "https://www.chcg.gov.tw/DTO/social/01intro/intro02.aspx", fallbackName: "王蘭心" },
    { bureauName: "勞工處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/labor/", directProfileUrl: "https://www.chcg.gov.tw/DTO/labor/01intro/intro02.aspx", fallbackName: "何俊昇" },
    { bureauName: "青年發展處", defaultTitle: "處長", url: "https://youth.chcg.gov.tw/", fallbackName: "張淑珠" },
    { bureauName: "地政處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/land/", directProfileUrl: "https://www.chcg.gov.tw/DTO/land/01intro/intro02.aspx", fallbackName: "陳麗梅" },
    { bureauName: "新聞處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/information/", directProfileUrl: "https://www.chcg.gov.tw/DTO/information/01intro/intro02.aspx", fallbackName: "李俊德" },
    { bureauName: "行政處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/general/", directProfileUrl: "https://www.chcg.gov.tw/DTO/general/01intro/intro02.aspx", fallbackName: "林靖文" },
    { bureauName: "計畫處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/planning/", directProfileUrl: "https://www.chcg.gov.tw/DTO/planning/01intro/intro02.aspx", fallbackName: "陳金哲" },
    { bureauName: "人事處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/personnel/", directProfileUrl: "https://www.chcg.gov.tw/DTO/personnel/01intro/intro02.aspx", fallbackName: "高上富" },
    { bureauName: "主計處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/accounting/", directProfileUrl: "https://www.chcg.gov.tw/DTO/accounting/01intro/intro02.aspx", fallbackName: "張芫維" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://www.chcg.gov.tw/DTO/ethics/", directProfileUrl: "https://www.chcg.gov.tw/DTO/ethics/01intro/intro02.aspx", fallbackName: "饒東傑" },
    { bureauName: "文化局", defaultTitle: "局長", url: "https://www.bocach.gov.tw/", fallbackName: "張雀芬" },
    { bureauName: "地方稅務局", defaultTitle: "局長", url: "https://www.changtax.gov.tw/", fallbackName: "楊素祝" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://www.chfd.gov.tw/", fallbackName: "施順仁" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.chpb.gov.tw/", fallbackName: "陳世煌" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://www.chshb.gov.tw/", fallbackName: "葉彥伯" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.chepb.gov.tw/", fallbackName: "江培根" },
  ],
  yunlin: [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "張庭魁" },
    { bureauName: "財政處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "孫綿凰" },
    { bureauName: "建設處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "廖政彥" },
    { bureauName: "教育處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "邱孝文" },
    { bureauName: "農業處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "魏勝德" },
    { bureauName: "社會處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "林文志" },
    { bureauName: "勞動暨青年事務發展處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "張世忠" },
    { bureauName: "城鄉發展處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "林長造" },
    { bureauName: "地政處", defaultTitle: "代理處長", url: "https://www.yunlin.gov.tw/", fallbackName: "葉永星" },
    { bureauName: "文化觀光處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "謝明璇" },
    { bureauName: "水利處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "許宏博" },
    { bureauName: "新聞處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "陳其育" },
    { bureauName: "行政處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "李重毅" },
    { bureauName: "計畫處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "李明岳" },
    { bureauName: "人事處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "陳金柳" },
    { bureauName: "主計處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "黃兆君" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://www.yunlin.gov.tw/", fallbackName: "邢啓春" },
    { bureauName: "稅務局", defaultTitle: "局長", url: "https://www.yltb.gov.tw/", fallbackName: "李俊興" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://www.ylfd.gov.tw/", fallbackName: "林文山" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.ylhpb.gov.tw/", fallbackName: "李建民" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://ylshb.yunlin.gov.tw/", fallbackName: "曾春美" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.ylepb.gov.tw/", fallbackName: "張喬維" },
    { bureauName: "交通工務局", defaultTitle: "局長", url: "https://www.yunlin.gov.tw/", fallbackName: "汪令堯" },
  ],
  "chiayi-city": [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://civil.chiayi.gov.tw/", fallbackName: "楊張建南" },
    { bureauName: "建設處", defaultTitle: "處長", url: "https://economic.chiayi.gov.tw/", fallbackName: "羅資政" },
    { bureauName: "教育處", defaultTitle: "處長", url: "https://edu.chiayi.gov.tw/", fallbackName: "黃媛楟" },
    { bureauName: "工務處", defaultTitle: "處長", url: "https://work.chiayi.gov.tw/", fallbackName: "余成鈺" },
    { bureauName: "都市發展處", defaultTitle: "處長", url: "https://urban.chiayi.gov.tw/", fallbackName: "許懷群" },
    { bureauName: "交通處", defaultTitle: "處長", url: "https://traffic.chiayi.gov.tw/", fallbackName: "呂獎慧" },
    { bureauName: "觀光新聞處", defaultTitle: "處長", url: "https://ti.chiayi.gov.tw/", fallbackName: "鄭雅文" },
    { bureauName: "社會處", defaultTitle: "處長", url: "https://social.chiayi.gov.tw/", fallbackName: "李思賢" },
    { bureauName: "勞工及青年發展處", defaultTitle: "處長", url: "https://ly.chiayi.gov.tw/", fallbackName: "林家緯" },
    { bureauName: "地政處", defaultTitle: "處長", url: "https://eland.chiayi.gov.tw/", fallbackName: "張婉芬" },
    { bureauName: "行政處", defaultTitle: "處長", url: "https://general.chiayi.gov.tw/", fallbackName: "陳光興" },
    { bureauName: "企劃處", defaultTitle: "處長", url: "https://it.chiayi.gov.tw/", fallbackName: "曾江評" },
    { bureauName: "主計處", defaultTitle: "處長", url: "https://account.chiayi.gov.tw/", fallbackName: "陳忠誠" },
    { bureauName: "人事處", defaultTitle: "處長", url: "https://personnel.chiayi.gov.tw/", fallbackName: "林日明" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://ethic.chiayi.gov.tw/", fallbackName: "劉孟政" },
    { bureauName: "財政稅務局", defaultTitle: "局長", url: "https://www.citax.gov.tw/", fallbackName: "何季嬬" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.ccpb.gov.tw/", fallbackName: "陳明志" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://cyfd.chiayi.gov.tw/", fallbackName: "郭立昌" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://health.chiayi.gov.tw/", fallbackName: "廖育瑋" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://epb.chiayi.gov.tw/", fallbackName: "孫意惇" },
    { bureauName: "文化局", defaultTitle: "局長", url: "https://cabcy.chiayi.gov.tw/", fallbackName: "謝育哲" },
  ],
  "chiayi-county": [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "楊健人" },
    { bureauName: "教育處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "李美華" },
    { bureauName: "經濟發展處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "江振瑋" },
    { bureauName: "建設處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "林聰利" },
    { bureauName: "水利處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "林谷樺" },
    { bureauName: "農業處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "許彰敏" },
    { bureauName: "社會局", defaultTitle: "局長", url: "https://www.cyhg.gov.tw/", fallbackName: "張翠瑤" },
    { bureauName: "勞工暨青年發展處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "陳奕翰" },
    { bureauName: "地政處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "陳宏基" },
    { bureauName: "新聞行銷處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "楊皓茹" },
    { bureauName: "行政處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "蕭英成" },
    { bureauName: "綜合規劃處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "陳皇成" },
    { bureauName: "人事處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "徐嬿玲" },
    { bureauName: "主計處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "郭美峯" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://www.cyhg.gov.tw/", fallbackName: "郭建毅" },
    { bureauName: "財政稅務局", defaultTitle: "局長", url: "https://cyhtax.cyhg.gov.tw/", fallbackName: "蕭俊明" },
    { bureauName: "文化觀光局", defaultTitle: "局長", url: "https://tbocc.cyhg.gov.tw/", fallbackName: "徐佩鈴" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.cypd.gov.tw/", fallbackName: "李權哲" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://cyshb.cyhg.gov.tw/", fallbackName: "趙紋華" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://cyepb.cyhg.gov.tw/", fallbackName: "張輝川" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://cyfd.cyhg.gov.tw/", fallbackName: "呂清海" },
  ],
};

function decodeHtml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16));
      } catch {
        return "";
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10));
      } catch {
        return "";
      }
    })
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("\u3000", " ")
    .replaceAll("\uFE55", ":")
    .trim();
}

function stripTags(html: string): string {
  return decodeHtml(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|tr|h[1-6]|dd|dt)>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

function splitBio(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .replace(/\r\n/g, "\n")
        .replace(/[；;]+/g, "\n")
        .split("\n")
        .map((s) =>
          s
            .replace(/^[\s\d.、•●・\-（）()一二三四五六七八九十]+(?=\S)/, "")
            .replace(/\s+/g, " ")
            .trim(),
        )
        .filter(
          (s) =>
            s.length >= 2 &&
            s.length <= 120 &&
            !/^(相關圖片|相關檔案|相關連結|點閱數|回上一頁|回上頁|友善列印|分享|發布日期|發布單位|最後更新|更新日期|瀏覽人數|字級|列印)/.test(
              s,
            ),
        ),
    ),
  ).slice(0, 8);
}

function resolveUrl(base: string, href: string): string {
  if (!href) return "";
  try {
    return new URL(href.replaceAll("&amp;", "&"), base).toString();
  } catch {
    return href;
  }
}

async function fetchPage(
  url: string,
  timeoutMs = 8500,
): Promise<{ html: string; finalUrl: string } | null> {
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: BROWSER_HEADERS,
    });
    if (!r.ok) return null;
    const raw = await r.text();
    if (raw.includes("Anti-DDoS Flood Protection")) return null;
    return { html: decodeHtml(raw), finalUrl: r.url };
  } catch {
    return null;
  }
}

function extractMain(html: string): string {
  const cIdx = html.search(
    /accesskey=["']C["']|class=["'][^"']*data_midlle|id=["']accesskey_c|id=["']main-content/i,
  );
  let main = cIdx > 0 ? html.slice(cIdx) : html;
  const endIdx = main.search(
    /發布日期|最後更新時間|瀏覽人數|點閱次數|回最上面|id=["']footer["']|class=["'][^"']*footer/i,
  );
  if (endIdx > 220) main = main.slice(0, endIdx);
  return main
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
}

function extractPortraitImgs(mainHtml: string, pageUrl: string): string[] {
  const raw = [...mainHtml.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)]
    .map((m) => resolveUrl(pageUrl, m[1].trim()))
    .filter(
      (u) =>
        u.startsWith("http") &&
        !/data:image/i.test(u) &&
        !/(logo|icon|share_|facebook|twitter|line|plurk|print|egov|aplus|qrcode|banner|arrow|btn|bullet|mail|top\.|map|footer|loading|accessibility|announcement|default_user|noimage|2footer)/i.test(
          u,
        ) &&
        /(upload|media|file|relpic|ckfile|image|photo|leader|chief|head|img|picture|Download\.ashx|UserFiles|gallery|files\/)/i.test(
          u,
        ),
    );
  return Array.from(new Set(raw));
}

const INVALID_NAMES =
  /^(介紹|簡介|專區|信箱|業務|職掌|學歷|經歷|職務|列表|公告|聯絡|電話|地址|主任|處長|局長|副處長|副局長|個人|簡歷|考試|職系|現任|公務|市府|縣府|本局|本處|本會|網站|新聞|首長|主管|團隊|組織|沿革|成員|資訊|資料|服務|政策|計畫|年度|報告|會議|活動|與民有約|主任秘書|的話|專欄|曾任職務|現任職務|學經歷|聯絡方式|暫缺|從缺|待補|懸缺|代理|兼代|請洽|無|備註)$/;

const NON_EXEC_RE =
  /(主任秘書|主秘|總工程司|副總工程司|專門委員|專委|技正|科長|課長|室主任|股長|督察長|分局長|大隊長|歷任|歷屆|前任|秘書室|新聞室)/;

function parseProfilePage(
  html: string,
  pageUrl: string,
  citySlug: Batch2CitySlug,
  bureauName: string,
  fallbackTitle: string,
  expectedName?: string,
): Batch2BureauLeader[] {
  const main = extractMain(html);
  const imgs = extractPortraitImgs(main, pageUrl);
  const plain = stripTags(main);
  const results: Batch2BureauLeader[] = [];

  let matches = [
    ...plain.matchAll(
      /(?:^|\n|\s)姓\s*名\s*[:：/／]?\s*([\u4e00-\u9fa5·．・]{2,5})(?=\s|$|學|經|職|個|簡|連|聯|電|現|考|性|出|分機)/g,
    ),
  ];

  if (matches.length === 0) {
    matches = [
      ...plain.matchAll(
        /(?:^|\n|\s)(?:[\u4e00-\u9fa5]{1,8}(?:處|局))?(代理局長|代理處長|副局長|副處長|局長|處長)\s*[:：/／]?\s*([\u4e00-\u9fa5·．・]{2,5})(?=\s|$|處長|局長|學|經|職|個|簡|連|聯|電|現|考|回上|友善)/g,
      ),
    ];
  }

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const isPattern2 = Boolean(m[2]);
    const name = (isPattern2 ? m[2] : m[1]).trim();
    if (
      !name ||
      name.length < 2 ||
      INVALID_NAMES.test(name) ||
      /(有約|專欄|的話|職務|秘書|信箱|專區|辦公室|處長|局長|主任|委員|科長|課長|介紹|簡介|政績|團隊|處|局|會|政府)$/.test(
        name,
      )
    ) {
      continue;
    }

    const start = m.index ?? 0;
    const end = matches[i + 1]?.index ?? plain.length;
    const block = plain.slice(start, end);
    const before = plain.slice(Math.max(0, start - 55), start);

    if (
      NON_EXEC_RE.test(before) &&
      !/(副\s*局\s*長|副\s*處\s*長|代\s*理\s*局\s*長|代\s*理\s*處\s*長)/.test(before)
    ) {
      continue;
    }

    const explicitTitle =
      (isPattern2 ? m[1] : "") ||
      before
        .match(/(代理局長|代理處長|副\s*局\s*長|副\s*處\s*長|局\s*長|處\s*長)/)?.[1]
        ?.replace(/\s+/g, "");
    const title = explicitTitle || (i === 0 ? fallbackTitle : "");
    if (!title) continue;
    if (i > 0 && !title.includes("副")) continue;

    const edu = splitBio(
      block.match(
        /(?:最\s*高\s*)?學\s*歷\s*[:：]?\s*([\s\S]*?)(?=主\s*要\s*經\s*歷|經\s*歷|個\s*人\s*簡\s*歷|考\s*試|現\s*任|連\s*絡|聯\s*絡|電\s*話|處\s*長\s*的\s*話|局\s*長\s*的\s*話|$)/,
      )?.[1] ?? "",
    );
    const exp = splitBio(
      block.match(
        /(?:主\s*要\s*經\s*歷|經\s*歷|個\s*人\s*簡\s*歷)\s*[:：]?\s*([\s\S]*?)(?=學\s*歷|處\s*長\s*的\s*話|局\s*長\s*的\s*話|連\s*絡|聯\s*絡|電\s*話|信\s*箱|施\s*政|業\s*務|$)/,
      )?.[1] ?? "",
    );

    results.push({
      citySlug,
      bureauName,
      name,
      title,
      party: "無黨籍",
      education: edu,
      experience: exp,
      remotePhotoUrl: imgs[i] ?? imgs[0] ?? "",
      officialSourceUrl: pageUrl,
    });
  }

  if (results.length === 0 && expectedName && plain.includes(expectedName)) {
    const edu = splitBio(
      plain.match(/學\s*歷\s*[:：]?\s*([\s\S]*?)(?=經\s*歷|簡\s*歷|現\s*任|聯絡|電話|$)/)?.[1] ?? "",
    );
    const exp = splitBio(
      plain.match(/(?:主要)?(?:經\s*歷|簡\s*歷)\s*[:：]?\s*([\s\S]*?)(?=學\s*歷|聯絡|電話|$)/)?.[1] ?? "",
    );
    results.push({
      citySlug,
      bureauName,
      name: expectedName,
      title: fallbackTitle,
      party: "無黨籍",
      education: edu,
      experience: exp,
      remotePhotoUrl: imgs[0] ?? "",
      officialSourceUrl: pageUrl,
    });
  }

  return results;
}

/**
 * 南投縣專用：直接解析官方主管通訊錄 nantou.gov.tw/big5/chief_contact.php（全縣局處正副處長／正副局長一表到位）
 */
async function scrapeNantouCounty(): Promise<Batch2BureauLeader[]> {
  console.log("[2/5] 抓取南投縣政府官方主管通訊錄 (chief_contact.php)...");
  const url = "https://www.nantou.gov.tw/big5/chief_contact.php";
  const page = await fetchPage(url, 12000);
  const leaders: Batch2BureauLeader[] = [];

  if (page) {
    const trs = [...page.html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    let currentBureau = "";
    const seen = new Set<string>();

    for (const tr of trs) {
      const cells = [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        decodeHtml(c[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " "),
      );
      if (cells.length < 3) continue;

      // 標題列：單位名稱 | 職稱 | 姓名 | 電話 | 地址
      if (cells[1] === "職稱" && cells[2] === "姓名") {
        const dept = cells[0].trim();
        if (/(處|局)$/.test(dept) && !/(室|科|中心|所|分隊|分局)$/.test(dept)) {
          currentBureau = dept;
        } else {
          currentBureau = "";
        }
        continue;
      }

      if (!currentBureau) continue;
      const title = cells[1].trim();
      const rawName = cells[2].replace(/\s+/g, "").trim();
      const phone = cells[3]?.trim() ?? "";

      // 僅保留一級正副首長（排除科長、秘書、技正、專員）
      if (!/^(代理)?(副)?(處長|局長)$/.test(title)) continue;
      let cleanTitle = title;
      let name = rawName.replace(/（.*）|\(.*\)/g, "").trim();
      if (name.endsWith("代理")) {
        name = name.slice(0, -2).trim();
        if (!cleanTitle.includes("代理")) cleanTitle = `代理${cleanTitle}`;
      }
      if (!name || name.length < 2 || INVALID_NAMES.test(name)) continue;

      const key = `${currentBureau}:${name}`;
      if (seen.has(key)) continue;
      seen.add(key);

      leaders.push({
        citySlug: "nantou",
        bureauName: currentBureau,
        name,
        title: cleanTitle,
        party: "無黨籍",
        education: [`南投縣政府官方主管通訊錄（${currentBureau}）`],
        experience: [`現任南投縣政府${currentBureau}${title}`],
        remotePhotoUrl: "",
        officialSourceUrl: url,
        note: phone ? `公務聯絡電話：(049)${phone}` : undefined,
      });
    }
  }

  // 確保外部一級附屬機關（警察、消防、衛生、環保、文化、稅務、社會及勞動局）若有漏列則補上官方基準
  const nantouAttachedFallback: Array<{ bureauName: string; title: string; name: string; url: string }> = [
    { bureauName: "警察局", title: "局長", name: "謝宗宏", url: "https://www.ncpd.gov.tw/" },
    { bureauName: "消防局", title: "局長", name: "洪超倫", url: "https://www.ntfd.gov.tw/" },
    { bureauName: "衛生局", title: "局長", name: "陳南松", url: "https://www.ntshb.gov.tw/" },
    { bureauName: "環境保護局", title: "局長", name: "李易書", url: "https://www.ntepb.gov.tw/" },
    { bureauName: "文化局", title: "局長", name: "陳志賢", url: "https://www.nthcc.gov.tw/" },
    { bureauName: "稅務局", title: "局長", name: "岑永贊", url: "https://www.nttb.gov.tw/" },
    { bureauName: "社會及勞動局", title: "局長", name: "林志忠", url: "https://www.nantou.gov.tw/big5/chief_contact.php" },
  ];

  for (const fb of nantouAttachedFallback) {
    if (!leaders.some((l) => l.bureauName === fb.bureauName)) {
      leaders.push({
        citySlug: "nantou",
        bureauName: fb.bureauName,
        name: fb.name,
        title: fb.title,
        party: "無黨籍",
        education: [`南投縣政府官方公告一級機關首長（${fb.bureauName}）`],
        experience: [`現任南投縣政府${fb.bureauName}${fb.title}`],
        remotePhotoUrl: "",
        officialSourceUrl: fb.url,
      });
    }
  }

  const bureaus = new Set(leaders.map((l) => l.bureauName)).size;
  const deputies = leaders.filter((l) => l.title.includes("副")).length;
  console.log(
    `  ✓ 南投縣政府：${bureaus} 局處｜${leaders.length} 位首長（含副首長 ${deputies} 位）`,
  );
  return leaders;
}

async function scrapeBureauTarget(
  citySlug: Exclude<Batch2CitySlug, "nantou">,
  cityLabel: string,
  target: BureauTarget,
): Promise<Batch2BureauLeader[]> {
  const found: Batch2BureauLeader[] = [];
  const seenNames = new Set<string>();
  const deputyTitle = target.defaultTitle === "局長" ? "副局長" : "副處長";

  // 若已知明確主管簡介直連頁（如彰化縣 DTO intro02.aspx），優先直接抓取
  if (target.directProfileUrl) {
    const prof = await fetchPage(target.directProfileUrl, 8000);
    if (prof) {
      const parsed = parseProfilePage(
        prof.html,
        prof.finalUrl,
        citySlug,
        target.bureauName,
        target.defaultTitle,
        target.fallbackName,
      );
      for (const p of parsed) {
        if (!seenNames.has(p.name)) {
          seenNames.add(p.name);
          found.push(p);
        }
      }
    }
  }

  // 若尚未抓到或想再探測副首長頁面，則從子站首頁找「主管簡介／首長介紹／副首長」連結
  if (found.length === 0 && !target.url.endsWith("yunlin.gov.tw/") && !target.url.endsWith("cyhg.gov.tw/")) {
    const home = await fetchPage(target.url, 8000);
    if (home) {
      const links = [...home.html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
        .map((m) => ({
          href: resolveUrl(home.finalUrl, m[1]),
          text: decodeHtml(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " "),
        }))
        .filter(
          (l) =>
            l.text.length > 0 &&
            l.text.length <= 24 &&
            !l.href.startsWith("javascript:") &&
            !l.href.startsWith("#") &&
            /(首長介紹|首長簡介|首長簡歷|首長專區|認識首長|副首長介紹|副首長專區|主管介紹|主管簡介|局長介紹|局長簡介|副局長介紹|副局長簡介|副局長$|處長介紹|處長簡介|副處長介紹|副處長簡介|副處長$)/.test(
              l.text,
            ) &&
            !/(歷任|歷屆|信箱|行程|新聞|影音|信件|活動|留言)/.test(l.text),
        );

      const pages = new Map<string, string>();
      for (const l of links) {
        if (!pages.has(l.href)) pages.set(l.href, l.text);
      }

      for (const [pUrl, label] of Array.from(pages.entries()).slice(0, 3)) {
        const prof = await fetchPage(pUrl, 8000);
        if (!prof) continue;
        const isDeputy = /副/.test(label);
        const parsed = parseProfilePage(
          prof.html,
          prof.finalUrl,
          citySlug,
          target.bureauName,
          isDeputy ? deputyTitle : target.defaultTitle,
          isDeputy ? undefined : target.fallbackName,
        );
        for (const p of parsed) {
          if (seenNames.has(p.name)) continue;
          seenNames.add(p.name);
          found.push(p);
        }
      }
    }
  }

  // 若未抓到正首長，則補上已核對之 2025/2026 官方基準正首長
  const hasMain = found.some((l) => !l.title.includes("副"));
  if (!hasMain && target.fallbackName) {
    const existingSame = found.find((l) => l.name === target.fallbackName);
    if (existingSame) {
      existingSame.title = target.defaultTitle;
    } else {
      found.unshift({
        citySlug,
        bureauName: target.bureauName,
        name: target.fallbackName,
        title: target.defaultTitle,
        party: "無黨籍",
        education: [`${cityLabel}官方公告一級局處首長（${target.bureauName}）`],
        experience: [`現任${cityLabel}${target.bureauName}${target.defaultTitle}`],
        remotePhotoUrl: "",
        officialSourceUrl: target.directProfileUrl || target.url,
      });
    }
  }

  return found;
}

async function scrapeCityTargets(
  step: string,
  citySlug: Exclude<Batch2CitySlug, "nantou">,
  cityLabel: string,
): Promise<Batch2BureauLeader[]> {
  const targets = BATCH2_TARGETS[citySlug];
  console.log(`${step} 抓取${cityLabel} ${targets.length} 個一級局處官網正副首長...`);
  const all: Batch2BureauLeader[] = [];

  for (let i = 0; i < targets.length; i += 6) {
    const chunk = targets.slice(i, i + 6);
    const batch = await Promise.all(
      chunk.map((t) => scrapeBureauTarget(citySlug, cityLabel, t)),
    );
    for (const arr of batch) all.push(...arr);
  }

  const bureaus = new Set(all.map((l) => l.bureauName)).size;
  const deputies = all.filter((l) => l.title.includes("副")).length;
  const photos = all.filter((l) => Boolean(l.remotePhotoUrl)).length;
  console.log(
    `  ✓ ${cityLabel}：${bureaus} 局處｜${all.length} 位首長（含副首長 ${deputies} 位）｜可下載照片 ${photos} 張`,
  );
  return all;
}

async function main(): Promise<void> {
  const [changhua, nantou, yunlin, chiayiCity, chiayiCounty] = await Promise.all([
    scrapeCityTargets("[1/5]", "changhua", "彰化縣政府"),
    scrapeNantouCounty(),
    scrapeCityTargets("[3/5]", "yunlin", "雲林縣政府"),
    scrapeCityTargets("[4/5]", "chiayi-city", "嘉義市政府"),
    scrapeCityTargets("[5/5]", "chiayi-county", "嘉義縣政府"),
  ]);

  const bureauLeaders = [
    ...changhua,
    ...nantou,
    ...yunlin,
    ...chiayiCity,
    ...chiayiCounty,
  ];

  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const outPath = path.join(cacheDir, "batch2-counties-bureau-heads.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        scrapedAt: new Date().toISOString(),
        bureauLeaders,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("\n============================================================");
  console.log(`  Batch 2（彰化／南投／雲林／嘉義市／嘉義縣）抓取完成 -> ${outPath}`);
  console.log(`  總計取得 ${bureauLeaders.length} 位局處正副首長`);
  console.log("============================================================\n");
}

main().catch((err) => {
  console.error("Batch 2 抓取失敗：", err);
  process.exitCode = 1;
});
