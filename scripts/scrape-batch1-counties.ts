/**
 * Batch 1 四縣市（基隆市、新竹市、新竹縣、苗栗縣）一級局處正副首長與官方人像抓取腳本
 *
 * - 嚴格僅涵蓋 keelung、hsinchu-city、hsinchu-county、miaoli 四縣市
 * - 保留現有第 4 層局處可展開／收合名片，輸出第 5 層正副首長資料至 scripts/.cache/batch1-counties-bureau-heads.json
 * - 自動過濾科長／主秘／歷任首長與非人名字串，並排除無關素材圖（如新竹市副處長頁通用底圖）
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

export type Batch1CitySlug =
  | "keelung"
  | "hsinchu-city"
  | "hsinchu-county"
  | "miaoli";

export interface Batch1BureauLeader {
  citySlug: Batch1CitySlug;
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
  fallbackName?: string;
}

const BATCH1_TARGETS: Record<Batch1CitySlug, BureauTarget[]> = {
  keelung: [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/civil" },
    { bureauName: "財政處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/financial" },
    { bureauName: "教育處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/education" },
    { bureauName: "工務處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/publicworks" },
    { bureauName: "產業發展處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/economy", fallbackName: "蔡馥嚀" },
    { bureauName: "社會處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/social", fallbackName: "楊玉欣" },
    { bureauName: "地政處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/klland", fallbackName: "王英哲" },
    { bureauName: "交通處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/tourism" },
    { bureauName: "都市發展處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/urban", fallbackName: "張書維" },
    { bureauName: "綜合發展處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/development" },
    { bureauName: "兒童及少年事務處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/children" },
    { bureauName: "法制及勞動處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/legallabor", fallbackName: "劉邦繡" },
    { bureauName: "主計處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/accounting" },
    { bureauName: "人事處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/personnel" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://www.klcg.gov.tw/tw/ethics" },
    { bureauName: "文化觀光局", defaultTitle: "局長", url: "https://www.klcg.gov.tw/tw/klccab" },
    { bureauName: "稅務局", defaultTitle: "局長", url: "https://www.kltb.gov.tw/" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.klepb.klcg.gov.tw/", fallbackName: "馬仲豪" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://www.klchb.klcg.gov.tw/" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://www.klfd.klcg.gov.tw/" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.klg.gov.tw/cht/index.php" },
  ],
  "hsinchu-city": [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://dep-civil.hccg.gov.tw/ch/index.jsp", fallbackName: "曹永明" },
    { bureauName: "財政處", defaultTitle: "處長", url: "https://dep-finance.hccg.gov.tw/ch/index.jsp" },
    { bureauName: "產業發展處", defaultTitle: "處長", url: "https://dep-construction.hccg.gov.tw/ch/index.jsp" },
    { bureauName: "教育處", defaultTitle: "處長", url: "https://www.hc.edu.tw/", fallbackName: "童鳳嬌" },
    { bureauName: "工務處", defaultTitle: "處長", url: "https://dep-publicwork.hccg.gov.tw/ch/index.jsp", fallbackName: "陳明錚" },
    { bureauName: "都市發展處", defaultTitle: "處長", url: "https://urban.hccg.gov.tw/ch/index.jsp" },
    { bureauName: "交通處", defaultTitle: "處長", url: "https://dep-traffic.hccg.gov.tw/ch/index.jsp", fallbackName: "林正光" },
    { bureauName: "社會處", defaultTitle: "處長", url: "https://society.hccg.gov.tw/ch/index.jsp" },
    { bureauName: "勞工及青年處", defaultTitle: "處長", url: "https://dep-labor-youth.hccg.gov.tw/ch/index.jsp", fallbackName: "林昱志" },
    { bureauName: "地政處", defaultTitle: "處長", url: "https://land.hccg.gov.tw/", fallbackName: "何憲棋" },
    { bureauName: "城市行銷處", defaultTitle: "處長", url: "https://dep-tourism.hccg.gov.tw/ch/index.jsp" },
    { bureauName: "行政處", defaultTitle: "處長", url: "https://dep-administration.hccg.gov.tw/ch/index.jsp", fallbackName: "許智堡" },
    { bureauName: "養護工程處", defaultTitle: "處長", url: "https://www.hccg.gov.tw/parks/index", fallbackName: "李吳喜" },
    { bureauName: "數位發展處", defaultTitle: "處長", url: "https://digital.hccg.gov.tw/" },
    { bureauName: "主計處", defaultTitle: "處長", url: "https://dep-auditing.hccg.gov.tw/ch/index.jsp", fallbackName: "鄭淑芳" },
    { bureauName: "人事處", defaultTitle: "處長", url: "https://dep-personnel.hccg.gov.tw/ch/index.jsp", fallbackName: "柯孟瑩" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://dep-ethics.hccg.gov.tw/ch/index.jsp" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://dep.hcchb.gov.tw/ch/index.jsp", fallbackName: "陳厚全" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://119.hccg.gov.tw/", fallbackName: "李世恭" },
    { bureauName: "文化局", defaultTitle: "局長", url: "https://culture.hccg.gov.tw/", fallbackName: "王翔郁" },
    { bureauName: "稅務局", defaultTitle: "局長", url: "https://www.hcct.gov.tw/", fallbackName: "蘇蔚芳" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.hccepb.gov.tw/", fallbackName: "江盛任" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.hccp.gov.tw/ch/index.jsp", fallbackName: "許頌嘉" },
  ],
  "hsinchu-county": [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://civil.hsinchu.gov.tw/" },
    { bureauName: "財政處", defaultTitle: "處長", url: "https://finance.hsinchu.gov.tw/" },
    { bureauName: "教育局", defaultTitle: "局長", url: "https://doe.hcc.edu.tw/", fallbackName: "蔡淑貞" },
    { bureauName: "工務處", defaultTitle: "處長", url: "https://publicworks.hsinchu.gov.tw/" },
    { bureauName: "農業處", defaultTitle: "處長", url: "https://agriculture.hsinchu.gov.tw/" },
    { bureauName: "產業發展處", defaultTitle: "處長", url: "https://www.hsinchu.gov.tw/", fallbackName: "陳盈州" },
    { bureauName: "社會處", defaultTitle: "處長", url: "https://social.hsinchu.gov.tw/" },
    { bureauName: "勞工處", defaultTitle: "處長", url: "https://labor.hsinchu.gov.tw/", fallbackName: "湯紹堂" },
    { bureauName: "地政處", defaultTitle: "處長", url: "https://land.hsinchu.gov.tw/" },
    { bureauName: "交通旅遊處", defaultTitle: "處長", url: "https://traffic.hsinchu.gov.tw/", fallbackName: "姜禮仙" },
    { bureauName: "傳播行銷處", defaultTitle: "處長", url: "https://www.hsinchu.gov.tw/", fallbackName: "蔡宜綾" },
    { bureauName: "原住民族行政處", defaultTitle: "處長", url: "https://indigenous.hsinchu.gov.tw/" },
    { bureauName: "人事處", defaultTitle: "處長", url: "https://personnel.hsinchu.gov.tw/" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://ethics.hsinchu.gov.tw/" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://www.hcshb.gov.tw/", fallbackName: "殷東成" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.hcepb.gov.tw/", fallbackName: "朱振群" },
    { bureauName: "稅務局", defaultTitle: "局長", url: "https://www.chutax.gov.tw/" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.hchpb.gov.tw/", fallbackName: "林建隆" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://fire.hsinchu.gov.tw/cht/index.php" },
    { bureauName: "文化局", defaultTitle: "局長", url: "https://www.hchcc.gov.tw/" },
  ],
  miaoli: [
    { bureauName: "民政處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/civil_affairs/", fallbackName: "巫志偉" },
    { bureauName: "財政處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/finance/", fallbackName: "郭春美" },
    { bureauName: "水利處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/economic_affairs/" },
    { bureauName: "交通工務處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/public_works/" },
    { bureauName: "教育處", defaultTitle: "處長", url: "https://www.mlc.edu.tw/System/main/Home/Index.php" },
    { bureauName: "社會處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/social_affairs/", fallbackName: "張國棟" },
    { bureauName: "農業處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/agriculture/" },
    { bureauName: "地政處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/land/", fallbackName: "梁煜誠" },
    { bureauName: "工商發展處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/economic_development/" },
    { bureauName: "勞工及青年發展處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/labor_youth/", fallbackName: "王浩中" },
    { bureauName: "原住民族及族群發展處", defaultTitle: "處長", url: "https://cipa.miaoli.gov.tw/", fallbackName: "盧曉玲" },
    { bureauName: "長期照護處", defaultTitle: "處長", url: "https://longcare.miaoli.gov.tw/", fallbackName: "莊素玲" },
    { bureauName: "行政處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/general_affairs/" },
    { bureauName: "數位研考處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/digital_research/", fallbackName: "黃智群" },
    { bureauName: "主計處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/accounting/" },
    { bureauName: "人事處", defaultTitle: "處長", url: "http://newperson.miaoli.gov.tw/FrontWebSite/IndexMain.aspx" },
    { bureauName: "政風處", defaultTitle: "處長", url: "https://www.miaoli.gov.tw/civil_service/" },
    { bureauName: "警察局", defaultTitle: "局長", url: "https://www.mpb.gov.tw/" },
    { bureauName: "衛生局", defaultTitle: "局長", url: "https://www.mlshb.gov.tw/", fallbackName: "楊文志" },
    { bureauName: "環境保護局", defaultTitle: "局長", url: "https://www.mlepb.gov.tw/", fallbackName: "沈鳳臺" },
    { bureauName: "消防局", defaultTitle: "局長", url: "https://www.mlfd.gov.tw/" },
    { bureauName: "文化觀光局", defaultTitle: "局長", url: "https://www.mlc.gov.tw/" },
    { bureauName: "稅務局", defaultTitle: "局長", url: "https://www.mlftax.gov.tw/" },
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
  timeoutMs = 9000,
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
  // 注意：基隆市政府頁面「回上一頁」出現在主文圖片與學經歷上方，故不可在回上一頁截斷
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
        !/(logo|icon|share_|facebook|twitter|line|plurk|print|egov|aplus|qrcode|banner|arrow|btn|bullet|mail|top\.|map|footer|loading|accessibility|announcement|abstract-1264071|default_user|noimage)/i.test(
          u,
        ) &&
        /(upload|media|file|relpic|ckfile|image|photo|leader|chief|head|img|picture|wSite\/public\/Attachment|userfiles|Download\.ashx|UserFiles|gallery)/i.test(
          u,
        ),
    );
  return Array.from(new Set(raw));
}

const INVALID_NAMES =
  /^(介紹|簡介|專區|信箱|業務|職掌|學歷|經歷|職務|列表|公告|聯絡|電話|地址|主任|處長|局長|副處長|副局長|個人|簡歷|考試|職系|現任|公務|市府|縣府|本局|本處|本會|網站|新聞|首長|主管|團隊|組織|沿革|成員|資訊|資料|服務|政策|計畫|年度|報告|會議|活動|與民有約|主任秘書|的話|專欄|曾任職務|現任職務|學經歷|聯絡方式|預留區域|暫缺|從缺|待補|懸缺|代理|兼代)$/;

const NON_EXEC_RE =
  /(主任秘書|主秘|總工程司|副總工程司|專門委員|專委|技正|科長|課長|室主任|股長|督察長|分局長|大隊長|歷任|歷屆|前任|秘書室|新聞室|管理師)/;

function parseCountyProfile(
  html: string,
  pageUrl: string,
  citySlug: Batch1CitySlug,
  bureauName: string,
  fallbackTitle: string,
): Batch1BureauLeader[] {
  const main = extractMain(html);
  const imgs = extractPortraitImgs(main, pageUrl);
  const plain = stripTags(main);
  const results: Batch1BureauLeader[] = [];

  // 模式 1：姓 名 ： XXX
  let matches = [
    ...plain.matchAll(
      /(?:^|\n|\s)姓\s*名\s*[:：/／]?\s*([\u4e00-\u9fa5·．・]{2,5})(?=\s|$|學|經|職|個|簡|連|聯|電|現|考|性|出|分機)/g,
    ),
  ];

  // 模式 2：基隆/各縣市常見「民政處處長 呂謦煒」「局長 XXX」「副處長 XXX」「代理局長 XXX」
  if (matches.length === 0) {
    matches = [
      ...plain.matchAll(
        /(?:^|\n|\s)(?:[\u4e00-\u9fa5]{1,8}(?:處|局))?(代理局長|代理處長|副局長|副處長|局長|處長)\s*[:：/／]?\s*([\u4e00-\u9fa5·．・]{2,5})(?=\s|$|處長|局長|學|經|職|個|簡|連|聯|電|現|考|回上|友善)/g,
      ),
    ];
  }

  // 模式 3：基隆常見倒裝「基隆市政府民政處呂謦煒處長」
  if (matches.length === 0) {
    const rev = plain.match(
      /(?:基隆市政府|新竹市政府|新竹縣政府|苗栗縣政府)[\u4e00-\u9fa5]{2,10}(?:處|局)([\u4e00-\u9fa5]{2,4})(代理處長|代理局長|副處長|副局長|處長|局長)/,
    );
    if (rev && !INVALID_NAMES.test(rev[1])) {
      const edu = splitBio(
        plain.match(/學\s*歷\s*[:：]?\s*([\s\S]*?)(?=經\s*歷|個人簡歷|現\s*任|聯絡|電話|發布日期|$)/)?.[1] ?? "",
      );
      const exp = splitBio(
        plain.match(/(?:主要)?(?:經\s*歷|個人簡歷)\s*[:：]?\s*([\s\S]*?)(?=學\s*歷|聯絡|電話|發布日期|點閱|$)/)?.[1] ?? "",
      );
      results.push({
        citySlug,
        bureauName,
        name: rev[1],
        title: rev[2],
        party: "無黨籍",
        education: edu,
        experience: exp,
        remotePhotoUrl: imgs[0] ?? "",
        officialSourceUrl: pageUrl,
      });
      return results;
    }
  }

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const isPattern2 = Boolean(m[2]);
    const name = (isPattern2 ? m[2] : m[1]).trim();
    if (
      !name ||
      name.length < 2 ||
      INVALID_NAMES.test(name) ||
      /(有約|專欄|的話|職務|秘書|信箱|專區|辦公室|處長|局長|主任|委員|科長|課長|介紹|簡介|政績|團隊|工程處|發展處|事務處|處|局|會)$/.test(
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

  return results;
}

async function scrapeOneBureau(
  citySlug: Batch1CitySlug,
  cityLabel: string,
  target: BureauTarget,
): Promise<Batch1BureauLeader[]> {
  const home = await fetchPage(target.url, 8000);
  const found: Batch1BureauLeader[] = [];
  const seenNames = new Set<string>();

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
          /(首長介紹|首長簡介|首長簡歷|首長專區|認識首長|副首長介紹|副首長專區|主管介紹|主管簡介|其他主管介紹|局長介紹|局長簡介|副局長介紹|副局長簡介|處長介紹|處長簡介|副處長介紹|副處長簡介|處長$|副處長$|局長$|副局長$)/.test(
            l.text,
          ) &&
          !/(歷任|歷屆|信箱|行程|新聞|影音|信件|信箋|活動|信箱|留言)/.test(l.text),
      );

    const pages = new Map<string, string>();
    for (const l of links) {
      if (!pages.has(l.href)) pages.set(l.href, l.text);
    }

    // 若命中「主管介紹」目錄頁（Content_List / cl.aspx / folder），再展開一層取正副首長頁
    const targetPages = new Map<string, string>();
    for (const [pUrl, label] of pages.entries()) {
      if (/(Content_List|cl\.aspx|folder)/i.test(pUrl)) {
        const listPage = await fetchPage(pUrl, 7000);
        if (listPage) {
          const subMain = extractMain(listPage.html);
          const subLinks = [
            ...subMain.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi),
          ]
            .map((m) => ({
              href: resolveUrl(listPage.finalUrl, m[1]),
              text: decodeHtml(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " "),
            }))
            .filter(
              (l) =>
                /(局長|副局長|處長|副處長|首長|副首長)/.test(l.text) &&
                !/(歷任|歷屆|信箱|科長|專員|專區|主管介紹)/.test(l.text),
            );
          for (const sl of subLinks) {
            if (!targetPages.has(sl.href)) targetPages.set(sl.href, sl.text);
          }
        }
      } else {
        targetPages.set(pUrl, label);
      }
    }

    const deputyTitle = target.defaultTitle === "局長" ? "副局長" : "副處長";

    // 若同時存在具體的「處長」「副處長」子頁，優先排除父目錄「主管介紹」
    const entries = Array.from(targetPages.entries());
    const hasSpecific = entries.some(([, lbl]) => /(處長|局長)/.test(lbl));
    const ordered = entries
      .filter(([, lbl]) => !hasSpecific || !/^主管介紹$/.test(lbl))
      .slice(0, 4);

    for (const [pUrl, label] of ordered) {
      const prof = await fetchPage(pUrl, 8000);
      if (!prof) continue;
      const isDeputy = /副/.test(label);
      const parsed = parseCountyProfile(
        prof.html,
        prof.finalUrl,
        citySlug,
        target.bureauName,
        isDeputy ? deputyTitle : target.defaultTitle,
      );
      for (const p of parsed) {
        if (seenNames.has(p.name)) continue;
        seenNames.add(p.name);
        found.push(p);
      }
    }
  }

  // 若子站未抓到正首長，但有 2025/2026 已核對基準名單則補上（若同名人物已以副首長身分抓到，直接升格為正首長保留照片與學經歷）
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
        officialSourceUrl: target.url,
      });
    }
  }

  return found;
}

async function scrapeCity(
  step: string,
  citySlug: Batch1CitySlug,
  cityLabel: string,
): Promise<Batch1BureauLeader[]> {
  const targets = BATCH1_TARGETS[citySlug];
  console.log(`${step} 抓取${cityLabel} ${targets.length} 個一級局處官網正副首長...`);
  const all: Batch1BureauLeader[] = [];

  for (let i = 0; i < targets.length; i += 6) {
    const chunk = targets.slice(i, i + 6);
    const batch = await Promise.all(
      chunk.map((t) => scrapeOneBureau(citySlug, cityLabel, t)),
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
  const [keelung, hsinchuCity, hsinchuCounty, miaoli] = await Promise.all([
    scrapeCity("[1/4]", "keelung", "基隆市政府"),
    scrapeCity("[2/4]", "hsinchu-city", "新竹市政府"),
    scrapeCity("[3/4]", "hsinchu-county", "新竹縣政府"),
    scrapeCity("[4/4]", "miaoli", "苗栗縣政府"),
  ]);

  const bureauLeaders = [
    ...keelung,
    ...hsinchuCity,
    ...hsinchuCounty,
    ...miaoli,
  ];

  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const outPath = path.join(cacheDir, "batch1-counties-bureau-heads.json");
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
  console.log(`  Batch 1（基隆／新竹市／新竹縣／苗栗）抓取完成 -> ${outPath}`);
  console.log(`  總計取得 ${bureauLeaders.length} 位局處正副首長`);
  console.log("============================================================\n");
}

main().catch((err) => {
  console.error("Batch 1 抓取失敗：", err);
  process.exitCode = 1;
});
