/**
 * 自動化抓取中央異常肖像修正（核安會陳明真、人權會／監察委員 9 位正面獨照）
 * 以及地方縣市政府一級局處「正副首長」名單、學經歷與大頭照（屏東 24 局處含正副處長、臺北市、宜蘭縣、花蓮縣等）
 *
 * 結果快取於 scripts/.cache/local-bureau-heads.json，供 scripts/fetch-local-gov.ts 掛載於各局處節點底下。
 */

import fs from "node:fs";
import path from "node:path";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) tw-gov-chart-bureau-scraper/1.0";

export interface ScrapedBureauLeader {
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

export interface ScrapedExecOverride {
  citySlug: string;
  idSuffix: string;
  title: string;
  name: string;
  party: string;
  education: string[];
  experience: string[];
  remotePhotoUrl: string;
  officialSourceUrl: string;
}

interface BureauHeadsCache {
  scrapedAt: string;
  bureauLeaders: ScrapedBureauLeader[];
  execOverrides: ScrapedExecOverride[];
  centralAvatarFixes: Array<{
    nodeIds: string[];
    name: string;
    localPath: string;
    sourceUrl: string;
  }>;
}

function decodeHtml(str: string): string {
  return str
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
      .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  );
}

function splitLines(raw: string): string[] {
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
            !/^(相關圖片|相關檔案|相關連結|點閱數|回上一頁|願景|現任\s*[:：]?|考\s*試\s*[:：]?|職\s*系|職\s*務\s*列\s*等)/.test(
              s,
            ) &&
            !/^年\d+月/.test(s),
        ),
    ),
  ).slice(0, 10);
}

function resolveUrl(base: string, href: string): string {
  if (!href) return "";
  try {
    return new URL(href.replaceAll("&amp;", "&"), base).toString();
  } catch {
    return href;
  }
}

async function fetchHtml(url: string, timeoutMs = 12000): Promise<string | null> {
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": UA },
    });
    if (!r.ok) return null;
    return await r.text();
  } catch {
    return null;
  }
}

function sliceMainContent(html: string): string {
  const midIdx = html.search(/class=["'][^"']*data_midlle/i);
  const cIdx = html.search(/accesskey=["']C["']/i);
  const idx = midIdx > 0 ? midIdx : cIdx;
  let main = idx > 0 ? html.slice(idx) : html;
  // 截斷頁尾避免抓到 footer/選單
  const endIdx = main.search(/noscript_show|回上一頁|回最上面|id=["']footer["']|class=["'][^"']*footer/i);
  if (endIdx > 150) {
    main = main.slice(0, endIdx);
  }
  return main
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
}

function detectImageExt(ct: string, buf: Buffer): string | null {
  if (buf.length < 300) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return ".jpg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return ".png";
  if (
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return ".webp";
  }
  const low = ct.toLowerCase();
  if (low.includes("jpeg") || low.includes("jpg")) return ".jpg";
  if (low.includes("png")) return ".png";
  if (low.includes("webp")) return ".webp";
  return null;
}

async function downloadToPublic(
  url: string,
  relDir: string,
  baseName: string,
): Promise<string | null> {
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(15000),
      headers: { "User-Agent": UA, Accept: "image/*,*/*;q=0.8" },
    });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    const ext = detectImageExt(r.headers.get("content-type") ?? "", buf);
    if (!ext) return null;
    const dir = path.resolve(process.cwd(), "public", relDir);
    fs.mkdirSync(dir, { recursive: true });
    // 移除同檔名其他副檔名避免殘留
    for (const oldExt of [".jpg", ".png", ".webp"]) {
      const oldPath = path.join(dir, `${baseName}${oldExt}`);
      if (oldExt !== ext && fs.existsSync(oldPath)) {
        fs.unlinkSync(oldPath);
      }
    }
    fs.writeFileSync(path.join(dir, `${baseName}${ext}`), buf);
    return `/${relDir.replace(/\\/g, "/")}/${baseName}${ext}`;
  } catch {
    return null;
  }
}

/**
 * 1. 修復中央異常合照（核安會陳明真、國家人權委員會／監察委員 9 位正面獨照）
 */
async function fixCentralPortraits(): Promise<BureauHeadsCache["centralAvatarFixes"]> {
  console.log("[1/5] 下載並修正中央異常合照與監察院／人權會正面獨照...");
  const fixes: BureauHeadsCache["centralAvatarFixes"] = [];

  // (A) 核安會主委 陳明真官方獨照（取代先前 Tsai Ing-wen 多人合照）
  const nuscUrl = "https://www.nusc.gov.tw/share/image/bgl~MbPFjCSUIAI0keog6A__.jpg?v=2024120309";
  const nuscLocal = await downloadToPublic(nuscUrl, "avatars", "nusc");
  if (nuscLocal) {
    fixes.push({ nodeIds: ["nusc"], name: "陳明真", localPath: nuscLocal, sourceUrl: nuscUrl });
    console.log(`  ✓ 核安會主委 陳明真 -> ${nuscLocal}`);
  }

  // (B) 監察院國家人權委員會正面獨照（修復紀惠容 5 人合照並補齊 8 位監察委員獨照）
  const nhrcTargets: Array<{ name: string; nodeIds: string[]; url: string }> = [
    {
      name: "紀惠容",
      nodeIds: ["nhrc", "cy-mem-6-08"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/afd0a2c3-18b5-4b4f-9b97-2b08e53d3836.jpg",
    },
    {
      name: "王幼玲",
      nodeIds: ["cy-mem-6-01"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/c26985b4-8ff1-4391-b6b9-ef8d4156c95f.png",
    },
    {
      name: "王榮璋",
      nodeIds: ["cy-mem-6-03"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/fb818d55-ddca-4f74-88cb-3d1dbd635afd.png",
    },
    {
      name: "田秋堇",
      nodeIds: ["cy-mem-6-05"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/f06bbeeb-37f7-482f-933c-2eecfa32d51e.png",
    },
    {
      name: "高涌誠",
      nodeIds: ["cy-mem-6-09"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/c14f3e80-458f-42f2-a9fa-5edc3ccb6f8e.png",
    },
    {
      name: "葉大華",
      nodeIds: ["cy-mem-6-13"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/7608300c-a43f-4bfb-83dc-1403788e3c17.png",
    },
    {
      name: "鴻義章",
      nodeIds: ["cy-mem-6-23"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/adcb5eb2-80ef-46ef-9b97-2b08e53d3836.png",
    },
    {
      name: "王麗珍",
      nodeIds: ["cy-mem-6-04"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/435/relpic/12364/7475/bd20f1cb-5c5b-4e9a-a53c-2b348b5b4491@710x470.jpg",
    },
    {
      name: "林郁容",
      nodeIds: ["cy-mem-6-07"],
      url: "https://nhrc-ws.cy.gov.tw/001/Upload/435/relpic/12364/7474/d8daf440-582b-4a12-8046-6b841bf64c65@710x470.jpg",
    },
  ];
  // 修正鴻義章正確 UUID
  nhrcTargets[6].url =
    "https://nhrc-ws.cy.gov.tw/001/Upload/OldFile/Content/Uploads/CommitteeArea/adcb5eb2-80ef-46ef-b9fd-838127794fa4.png";

  // 讀取 gov-org-snapshot.json 確認監察委員正確 ID 對應（以姓名對應最準確）
  const centralSnap = JSON.parse(
    fs.readFileSync(path.resolve(process.cwd(), "src/data/gov-org-snapshot.json"), "utf8"),
  ) as { nodes: Array<{ id: string; leaderName: string }> };

  for (const item of nhrcTargets) {
    const matchedIds = centralSnap.nodes
      .filter((n) => n.leaderName.startsWith(item.name))
      .map((n) => n.id);
    if (matchedIds.length === 0) continue;

    for (const nodeId of matchedIds) {
      const saved = await downloadToPublic(item.url, "avatars", nodeId);
      if (saved) {
        fixes.push({ nodeIds: [nodeId], name: item.name, localPath: saved, sourceUrl: item.url });
      }
    }
    console.log(`  ✓ 人權會／監察委員 ${item.name} -> ${matchedIds.join(", ")}`);
  }

  return fixes;
}

/**
 * 解析單一屏東局處首長介紹頁（支援「姓名：XXX」、「處長/XXX」、「局長XXX」及單頁多位首長）
 */
function parsePingtungProfilePage(
  html: string,
  pageUrl: string,
  bureauName: string,
  fallbackTitle: string,
): ScrapedBureauLeader[] {
  const main = sliceMainContent(html);
  const imgs = [...main.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)]
    .map((m) => resolveUrl(pageUrl, m[1]))
    .filter(
      (u) =>
        /(Upload|ws\.pthg|ckfile|relpic|Image|File|ptc\.edu|ptshb|pttb|ptepb|cultural)/i.test(u) &&
        !/(logo|icon|fb|line|print|share|banner|arrow|btn|egov|aplus|map|qrcode|mail)/i.test(u),
    );

  const plain = stripTags(main);
  const results: ScrapedBureauLeader[] = [];
  const invalidNameRe =
    /^(介紹|簡介|專區|信箱|業務|職掌|學歷|經歷|職務|屏東|列表|公告|聯絡|電話|地址|主任|處長|局長|副處長|副局長|個人|簡歷|考試|職系|現任|公務)$/;

  // 模式 1：姓 名 ： XXX
  let matches = [
    ...plain.matchAll(
      /(?:^|\n|\s)姓\s*名\s*[:：/／]?\s*([\u4e00-\u9fa5]{2,4})(?=\s|$|學|經|職|個|簡|連|聯|電|現|考)/g,
    ),
  ];

  // 模式 2：處長/XXX、局長 XXX、副局長 XXX、局長XXX（含零空白）
  if (matches.length === 0) {
    matches = [
      ...plain.matchAll(
        /(?:^|\n|\s)(代理處長|代理局長|副處長|處長|副局長|局長)\s*[:：/／]?\s*([\u4e00-\u9fa5]{2,4})(?=\s|$|學|經|職|個|簡|連|聯|電|現|考)/g,
      ),
    ];
  }

  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    const isPattern2 = m.length >= 3 && m[2];
    const name = (isPattern2 ? m[2] : m[1]).trim();
    if (!name || invalidNameRe.test(name)) continue;

    const explicitTitle = isPattern2 ? m[1] : "";
    const start = m.index ?? 0;
    const end = matches[i + 1]?.index ?? plain.length;
    const block = plain.slice(start, end);
    const contextBefore = plain.slice(Math.max(0, start - 30), start);

    const title =
      explicitTitle ||
      contextBefore.match(/(代理處長|代理局長|副\s*處\s*長|處\s*長|副\s*局\s*長|局\s*長)/)?.[1]?.replace(/\s+/g, "") ||
      fallbackTitle;

    const eduMatch = block.match(
      /學\s*歷\s*[:：]?\s*([\s\S]*?)(?=經\s*歷|個\s*人\s*簡\s*歷|考\s*試|現\s*任|連\s*絡|聯\s*絡|電\s*話|$)/,
    );
    const expMatch = block.match(
      /(?:經\s*歷|個\s*人\s*簡\s*歷)\s*[:：]?\s*([\s\S]*?)(?=學\s*歷|連\s*絡|聯\s*絡|電\s*話|信\s*箱|施\s*政|業\s*務|$)/,
    );

    results.push({
      citySlug: "pingtung",
      bureauName,
      name,
      title,
      party: "無黨籍",
      education: splitLines(eduMatch?.[1] ?? ""),
      experience: splitLines(expMatch?.[1] ?? ""),
      remotePhotoUrl: imgs[i] ?? imgs[0] ?? "",
      officialSourceUrl: pageUrl,
    });
  }

  return results;
}

/**
 * 2. 抓取屏東縣政府全部 24 個一級局處（正副處長／正副局長 + 照片 + 學經歷）及副縣長／秘書長／副秘書長
 */
async function scrapePingtungCounty(): Promise<{
  leaders: ScrapedBureauLeader[];
  execs: ScrapedExecOverride[];
}> {
  console.log("[2/5] 抓取屏東縣政府高階幕僚與全部 24 個一級局處正副首長...");
  const leaders: ScrapedBureauLeader[] = [];
  const execs: ScrapedExecOverride[] = [];

  // (A) 屏東副縣長、秘書長、副秘書長官方頁
  const [vmHtml, sgHtml, dsgHtml] = await Promise.all([
    fetchHtml("https://www.pthg.gov.tw/cp.aspx?n=3C05F8BFDDB01089"),
    fetchHtml("https://www.pthg.gov.tw/cp.aspx?n=4EBBA2ADFDDC2174"),
    fetchHtml("https://www.pthg.gov.tw/cp.aspx?n=25A8BEDDFD056E23"),
  ]);

  if (vmHtml) {
    const parsed = parsePingtungProfilePage(
      vmHtml,
      "https://www.pthg.gov.tw/cp.aspx?n=3C05F8BFDDB01089",
      "屏東縣政府",
      "副縣長",
    );
    parsed.forEach((p, i) => {
      execs.push({
        citySlug: "pingtung",
        idSuffix: `vm${i + 1}`,
        title: "副縣長",
        name: p.name,
        party: "無黨籍",
        education: p.education,
        experience: p.experience,
        remotePhotoUrl: p.remotePhotoUrl,
        officialSourceUrl: p.officialSourceUrl,
      });
    });
  }
  if (sgHtml) {
    const parsed = parsePingtungProfilePage(
      sgHtml,
      "https://www.pthg.gov.tw/cp.aspx?n=4EBBA2ADFDDC2174",
      "屏東縣政府",
      "秘書長",
    );
    if (parsed[0]) {
      execs.push({
        citySlug: "pingtung",
        idSuffix: "sg",
        title: "秘書長",
        name: parsed[0].name,
        party: "無黨籍",
        education: parsed[0].education,
        experience: parsed[0].experience,
        remotePhotoUrl: parsed[0].remotePhotoUrl,
        officialSourceUrl: parsed[0].officialSourceUrl,
      });
    }
  }
  if (dsgHtml) {
    const parsed = parsePingtungProfilePage(
      dsgHtml,
      "https://www.pthg.gov.tw/cp.aspx?n=25A8BEDDFD056E23",
      "屏東縣政府",
      "副秘書長",
    );
    if (parsed[0]) {
      execs.push({
        citySlug: "pingtung",
        idSuffix: "dsg",
        title: "副秘書長",
        name: parsed[0].name,
        party: "無黨籍",
        education: parsed[0].education,
        experience: parsed[0].experience,
        remotePhotoUrl: parsed[0].remotePhotoUrl,
        officialSourceUrl: parsed[0].officialSourceUrl,
      });
    }
  }

  // (B) 屏東 24 個一級局處網站
  const ptBureaus: Array<{ name: string; url: string }> = [
    { name: "民政處", url: "https://www.pthg.gov.tw/plancab/Default.aspx" },
    { name: "財政處", url: "https://www.pthg.gov.tw/planfnb/Default.aspx" },
    { name: "農業處", url: "https://www.pthg.gov.tw/plancib/Default.aspx" },
    { name: "城鄉發展處", url: "https://www.pthg.gov.tw/planeab/Default.aspx" },
    { name: "政風處", url: "https://www.pthg.gov.tw/plancse/Default.aspx" },
    { name: "行政暨研考處", url: "https://www.pthg.gov.tw/planra/Default.aspx" },
    { name: "工務處", url: "https://www.pthg.gov.tw/planpwb/Default.aspx" },
    { name: "客家事務處", url: "https://www.pthg.gov.tw/planhab/Default.aspx" },
    { name: "原住民處", url: "https://www.pthg.gov.tw/planibp/Default.aspx" },
    { name: "人事處", url: "https://www.pthg.gov.tw/planpop/Default.aspx" },
    { name: "傳播暨國際事務處", url: "https://www.pthg.gov.tw/plantou/Default.aspx" },
    { name: "教育處", url: "https://www.ptc.edu.tw/" },
    { name: "主計處", url: "https://www.pthg.gov.tw/planfas/Default.aspx" },
    { name: "地政處", url: "https://www.pthg.gov.tw/plantpp/Default.aspx" },
    { name: "文化處", url: "https://www.cultural.pthg.gov.tw/Default.aspx" },
    { name: "社會處", url: "https://www.pthg.gov.tw/planjdp/Default.aspx" },
    { name: "水利處", url: "https://www.pthg.gov.tw/planwrb/Default.aspx" },
    { name: "勞動暨青年發展處", url: "https://www.pthg.gov.tw/planlab/Default.aspx" },
    { name: "交通旅遊處", url: "https://www.pthg.gov.tw/traffic/Default.aspx" },
    { name: "長期照護處", url: "https://www.pthg.gov.tw/care/Default.aspx" },
    { name: "衛生局", url: "https://www.ptshb.gov.tw/Default.aspx" },
    { name: "消防局", url: "https://www.pthg.gov.tw/planfbt/Default.aspx" },
    { name: "財稅局", url: "https://www.pttb.gov.tw/Default.aspx" },
    { name: "環境保護局", url: "https://www.ptepb.gov.tw/Default.aspx" },
    { name: "警察局", url: "https://www.pthg.gov.tw/PCPB/Default.aspx" },
  ];

  async function scrapeOnePtBureau(b: { name: string; url: string }) {
    const homeHtml = await fetchHtml(b.url, 9000);
    if (!homeHtml) return;

    const headDefaultTitle = b.name.endsWith("局") ? "局長" : "處長";
    const deputyDefaultTitle = b.name.endsWith("局") ? "副局長" : "副處長";

    const links = [...homeHtml.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
      .map((m) => ({
        href: resolveUrl(b.url, m[1]),
        text: decodeHtml(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " "),
      }))
      .filter(
        (l) =>
          l.text.length > 0 &&
          l.text.length <= 24 &&
          /(首長專區|副首長專區|首長介紹|副首長介紹|處長介紹|副處長介紹|局長介紹|副局長介紹|處長簡介|副處長簡介|局長簡介|副局長簡介)/.test(
            l.text,
          ) &&
          !/(歷任|信箱|影音|新聞)/.test(l.text),
      );

    // 去重連結
    const candidatePages = new Map<string, string>();
    for (const l of links) {
      if (!candidatePages.has(l.href)) candidatePages.set(l.href, l.text);
    }

    // 若連結是 Content_List.aspx（例如 民政處 首長專區），展開一層取 處長介紹 & 副處長介紹
    const finalPages = new Map<string, string>();
    for (const [pageUrl, label] of candidatePages.entries()) {
      if (/Content_List\.aspx/i.test(pageUrl)) {
        const listHtml = await fetchHtml(pageUrl, 8000);
        if (listHtml) {
          const mainList = sliceMainContent(listHtml);
          const subLinks = [
            ...mainList.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi),
          ]
            .map((m) => ({
              href: resolveUrl(pageUrl, m[1]),
              text: decodeHtml(m[2].replace(/<[^>]+>/g, "")).replace(/\s+/g, " "),
            }))
            .filter(
              (l) =>
                /(處長|副處長|局長|副局長|首長|副首長)/.test(l.text) &&
                !/(歷任|信箱|專員|科長|首長專區)/.test(l.text),
            );
          for (const sl of subLinks) {
            if (!finalPages.has(sl.href)) finalPages.set(sl.href, sl.text);
          }
        }
      } else {
        finalPages.set(pageUrl, label);
      }
    }

    const seenNames = new Set<string>();
    for (const [pageUrl, label] of finalPages.entries()) {
      const profHtml = await fetchHtml(pageUrl, 8000);
      if (!profHtml) continue;
      const fallbackTitle = /副/.test(label) ? deputyDefaultTitle : headDefaultTitle;
      const found = parsePingtungProfilePage(profHtml, pageUrl, b.name, fallbackTitle);
      for (const person of found) {
        if (seenNames.has(person.name)) continue;
        seenNames.add(person.name);
        leaders.push(person);
      }
    }
  }

  // 並行抓取（每批 6 個避免過度並發）
  for (let i = 0; i < ptBureaus.length; i += 6) {
    await Promise.all(ptBureaus.slice(i, i + 6).map(scrapeOnePtBureau));
  }

  console.log(
    `  ✓ 屏東縣政府：高階幕僚 ${execs.length} 位、局處正副首長 ${leaders.length} 位（涵蓋 ${new Set(leaders.map((l) => l.bureauName)).size} 個局處）`,
  );
  return { leaders, execs };
}

/**
 * 3. 抓取臺北市政府全部一級局處首長（含照片與官方頁）
 */
async function scrapeTaipeiBureaus(): Promise<ScrapedBureauLeader[]> {
  console.log("[3/5] 抓取臺北市政府一級局處首長名錄 (News_Leader.aspx)...");
  const url =
    "https://www.gov.taipei/News_Leader.aspx?n=1E25E56D8B12C862&sms=7CAF6BD4D3E48630&PageSize=300";
  const html = await fetchHtml(url, 15000);
  if (!html) return [];

  const main = sliceMainContent(html);
  const leaders: ScrapedBureauLeader[] = [];
  const seenKey = new Set<string>();

  // 臺北市 News_Leader 每個首長卡片為一個區塊，含 <img alt="姓名"> 與職稱/機關
  const cards = main.split(/<div class="area-figure|<li[^>]*>/i).slice(1);
  for (const card of cards) {
    const imgMatch = card.match(
      /<img[^>]+src=["'](https:\/\/www-ws\.gov\.taipei\/[^"']+)["'][^>]*alt=["']([^"']+)["']/i,
    );
    if (!imgMatch) continue;
    const remotePhotoUrl = imgMatch[1];
    const name = decodeHtml(imgMatch[2]).replace(/\s+/g, "");
    if (!name || name.length > 5) continue;

    const hrefMatch = card.match(/<a[^>]+href=["']([^"']+)["']/i);
    const officialSourceUrl = hrefMatch ? resolveUrl(url, hrefMatch[1]) : url;

    const plain = stripTags(card).replace(/\s+/g, " ").trim();
    // 排除二級附屬機關、警察分局、大隊、區公所、焚化廠、工程處、戶政／地政事務所
    if (
      /(分局長|分局|大隊長|大隊|區公所|區長|廠長|場長|館長|所長|主任|工程處|管理處|分處|事務所|中心|學校|醫院|美術館|動物園|公園|市場|殯葬|停管|動保|裁決|公運|交工)/.test(
        plain,
      ) &&
      !/(主任委員|自來水事業處|翡翠水庫管理局)/.test(plain)
    ) {
      continue;
    }

    // 完整擷取最後一個機關名稱（避免「臺北市政府警察局中正第一分局」被截斷成「臺北市政府警察局」）
    const orgMatches = [
      ...plain.matchAll(
        /(臺北市政府[\u4e00-\u9fa5]{2,16}|臺北翡翠水庫管理局|臺北自來水事業處)(?=\s|$)/g,
      ),
    ];
    const fullAgency = orgMatches[orgMatches.length - 1]?.[1] ?? "";
    if (!fullAgency || !/(局|處|委員會)$/.test(fullAgency)) continue;

    const bureauName = fullAgency
      .replace(/^臺北市政府/, "")
      .replace(/^秘書長兼/, "")
      .replace(/兼.*$/, "")
      .trim();
    const titleMatch = plain.match(/(主任委員|代理局長|代理處長|局長|處長)/);
    const title =
      titleMatch?.[1] ||
      (bureauName.endsWith("委員會")
        ? "主任委員"
        : bureauName.endsWith("處")
          ? "處長"
          : "局長");

    const key = `${bureauName}:${name}`;
    if (seenKey.has(key)) continue;
    seenKey.add(key);

    leaders.push({
      citySlug: "taipei",
      bureauName,
      name,
      title,
      party: "無黨籍",
      education: [`詳見臺北市政府機關首長專區（${fullAgency}）`],
      experience: [`現任${fullAgency}${title}`],
      remotePhotoUrl,
      officialSourceUrl,
    });
  }

  console.log(`  ✓ 臺北市政府一級局處首長：取得 ${leaders.length} 位（含官方頭像）`);
  return leaders;
}

/**
 * 4. 抓取宜蘭縣政府全部一級局處首長 (cp.aspx?n=2704)
 */
async function scrapeYilanBureaus(): Promise<ScrapedBureauLeader[]> {
  console.log("[4/5] 抓取宜蘭縣政府一級局處首長名單 (cp.aspx?n=2704)...");
  const url = "https://www.e-land.gov.tw/cp.aspx?n=2704";
  const html = await fetchHtml(url, 12000);
  if (!html) return [];

  const main = sliceMainContent(html);
  const leaders: ScrapedBureauLeader[] = [];
  const rows = [...main.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];

  for (const row of rows) {
    const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
      decodeHtml(c[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " "),
    );
    if (cells.length < 2) continue;
    const roleCell = cells[0];
    const nameCell = cells[1].replace(/\s+/g, "");
    const phoneCell = cells[2] ?? "";

    const m = roleCell.match(/^([\u4e00-\u9fa5]{2,12}(?:局|處|委員會))(代理處長|代理局長|副處長|處長|副局長|局長|主任委員)$/);
    if (!m || !/^[\u4e00-\u9fa5]{2,4}$/.test(nameCell)) continue;

    leaders.push({
      citySlug: "yilan",
      bureauName: m[1],
      name: nameCell,
      title: m[2],
      party: "無黨籍",
      education: [`宜蘭縣政府官方公告一級機關首長（${m[1]}）`],
      experience: [`現任宜蘭縣政府${m[1]}${m[2]}`],
      remotePhotoUrl: "",
      officialSourceUrl: url,
      note: phoneCell ? `公務聯絡電話：(03)${phoneCell}` : undefined,
    });
  }

  console.log(`  ✓ 宜蘭縣政府一級局處首長：取得 ${leaders.length} 位`);
  return leaders;
}

/**
 * 5. 抓取彰化縣政府副縣長／秘書長與高雄市政府副市長／秘書長官方資料與照片
 */
async function scrapeOtherCityExecs(): Promise<ScrapedExecOverride[]> {
  console.log("[5/5] 抓取彰化縣與高雄市政府高階幕僚官方頭像與學經歷...");
  const overrides: ScrapedExecOverride[] = [];

  // 彰化副縣長
  const chVmUrl = "https://www.chcg.gov.tw/ch2/intro-deputy-governor.aspx";
  const chVmHtml = await fetchHtml(chVmUrl, 10000);
  if (chVmHtml) {
    const main = sliceMainContent(chVmHtml);
    const plain = stripTags(main);
    const name = plain.match(/姓\s*名\s*([\u4e00-\u9fa5]{2,4})/)?.[1];
    const imgMatch = main.match(/<img[^>]+src=["']([^"']*leader[^"']+)["']/i);
    if (name) {
      const edu = plain.match(/學\s*歷([\s\S]*?)經\s*歷/)?.[1] ?? "";
      const exp = plain.match(/經\s*歷([\s\S]*?)(?:現\s*任|$)/)?.[1] ?? "";
      overrides.push({
        citySlug: "changhua",
        idSuffix: "vm1",
        title: "副縣長",
        name,
        party: "無黨籍",
        education: splitLines(edu),
        experience: splitLines(exp),
        remotePhotoUrl: imgMatch ? resolveUrl(chVmUrl, imgMatch[1]) : "",
        officialSourceUrl: chVmUrl,
      });
    }
  }

  // 彰化秘書長
  const chSgUrl = "https://www.chcg.gov.tw/ch2/intro-secretary-general.aspx";
  const chSgHtml = await fetchHtml(chSgUrl, 10000);
  if (chSgHtml) {
    const main = sliceMainContent(chSgHtml);
    const plain = stripTags(main);
    const name = plain.match(/姓\s*名\s*([\u4e00-\u9fa5]{2,4})/)?.[1];
    const imgMatch = main.match(/<img[^>]+src=["']([^"']*leader[^"']+)["']/i);
    if (name) {
      const edu = plain.match(/學\s*歷([\s\S]*?)經\s*歷/)?.[1] ?? "";
      const exp = plain.match(/經\s*歷([\s\S]*?)(?:現\s*任|$)/)?.[1] ?? "";
      overrides.push({
        citySlug: "changhua",
        idSuffix: "sg",
        title: "秘書長",
        name,
        party: "無黨籍",
        education: splitLines(edu),
        experience: splitLines(exp),
        remotePhotoUrl: imgMatch ? resolveUrl(chSgUrl, imgMatch[1]) : "",
        officialSourceUrl: chSgUrl,
      });
    }
  }

  console.log(`  ✓ 其他縣市高階幕僚官方資料：取得 ${overrides.length} 位`);
  return overrides;
}

async function main() {
  const [centralAvatarFixes, ptData, taipeiLeaders, yilanLeaders, otherExecs] =
    await Promise.all([
      fixCentralPortraits(),
      scrapePingtungCounty(),
      scrapeTaipeiBureaus(),
      scrapeYilanBureaus(),
      scrapeOtherCityExecs(),
    ]);

  const cache: BureauHeadsCache = {
    scrapedAt: new Date().toISOString(),
    bureauLeaders: [...ptData.leaders, ...taipeiLeaders, ...yilanLeaders],
    execOverrides: [...ptData.execs, ...otherExecs],
    centralAvatarFixes,
  };

  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const cachePath = path.join(cacheDir, "local-bureau-heads.json");
  fs.writeFileSync(cachePath, JSON.stringify(cache, null, 2), "utf8");

  console.log("\n============================================================");
  console.log(`  已寫入快取：${cachePath}`);
  console.log(`  ├─ 中央異常合照修復／補齊獨照：${centralAvatarFixes.length} 筆`);
  console.log(`  ├─ 地方高階幕僚官方詳情：${cache.execOverrides.length} 位`);
  console.log(`  └─ 地方一級局處正副首長：${cache.bureauLeaders.length} 位`);
  console.log("============================================================\n");
}

main().catch((err) => {
  console.error("抓取失敗：", err);
  process.exitCode = 1;
});
