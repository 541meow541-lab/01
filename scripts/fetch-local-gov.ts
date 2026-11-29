/**
 * 全台灣 22 縣市政府與縣市議會自動化官方資料抓取、頭像本地快取與 Supabase 同步腳本 (Phase 3)
 *
 * 串接官方來源：
 *   1. 內政部民政司「地方公職人員資訊專區」(www.moi.gov.tw/LocalOfficial.aspx)
 *      - 直轄市長 (n=578&TYP=KND0004) 與縣市長 (n=579&TYP=KND0005)：全體 22 位縣市長
 *      - 直轄市議員 (n=573&TYP=KND0001) 與縣市議員 (n=574&TYP=KND0002)：全體 22 縣市正副議長與全體議員 (~870 席)
 *      - 同步抓取官方詳細頁面 (LocalOfficial_Content.aspx) 取得完整學歷、簡歷、辦公地址與聯絡電話
 *   2. 政府資料開放平臺 (data.gov.tw Dataset 7307 → 人事行政總處 orglist.csv)
 *      - 抓取全 22 縣市政府現行有效一級局處機關組織樹
 *   3. 全台灣政黨與地方政團視覺註冊表 (src/data/party-registry.ts)
 *      - 正規化所有現役政黨與地方政團名稱並掛載對應正式公開黨徽
 *
 * 圖片防破圖機制：
 *   - 下載驗證全數地方首長、正副議長與縣市議員官方大頭照存入 `public/avatars/local/<id>.<ext>`
 *   - 寫入 Supabase `agencies` / `positions` / `people` / `terms`（upsert 防重複，不影響中央 297 筆資料）
 *   - 同步寫出本地快速載入快照 `src/data/local-gov-snapshot.json`
 *
 * 執行方式：
 *   npm run sync:local                   (自動沿用已快取頭像與學經歷)
 *   npm run sync:local -- --refresh      (強制重新下載全部地方頭像與詳情)
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import type { GovOfficialNode } from "../src/data/tw-central-gov";
import {
  getPartyStyle,
  normalizePartyName,
} from "../src/data/party-registry";

const MOI_BASE = "https://www.moi.gov.tw";
const MOI_ENDPOINTS = {
  mayors6: `${MOI_BASE}/LocalOfficial.aspx?n=578&TYP=KND0004&PageSize=100`,
  mayors16: `${MOI_BASE}/LocalOfficial.aspx?n=579&TYP=KND0005&PageSize=100`,
  council6: `${MOI_BASE}/LocalOfficial.aspx?n=573&TYP=KND0001&PageSize=1000`,
  council16: `${MOI_BASE}/LocalOfficial.aspx?n=574&TYP=KND0002&PageSize=1000`,
};
const DGPA_CSV_URL = "https://www.dgpa.gov.tw/open/code/orglist.csv";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) tw-gov-chart-local-sync/3.0";

export interface CityMeta {
  slug: string;
  name: string;
  govName: string;
  councilName: string;
  tier: "直轄市" | "縣" | "市";
  region: "六都" | "北部" | "中部" | "南部" | "東部" | "離島";
  govUrl: string;
  councilUrl: string;
}

export const TW_22_CITIES: CityMeta[] = [
  // 六都
  { slug: "taipei", name: "臺北市", govName: "臺北市政府", councilName: "臺北市議會", tier: "直轄市", region: "六都", govUrl: "https://www.gov.taipei/", councilUrl: "https://www.tcc.gov.tw/" },
  { slug: "new-taipei", name: "新北市", govName: "新北市政府", councilName: "新北市議會", tier: "直轄市", region: "六都", govUrl: "https://www.ntpc.gov.tw/", councilUrl: "https://www.ntp.gov.tw/" },
  { slug: "taoyuan", name: "桃園市", govName: "桃園市政府", councilName: "桃園市議會", tier: "直轄市", region: "六都", govUrl: "https://www.tycg.gov.tw/", councilUrl: "https://www.tycc.gov.tw/" },
  { slug: "taichung", name: "臺中市", govName: "臺中市政府", councilName: "臺中市議會", tier: "直轄市", region: "六都", govUrl: "https://www.taichung.gov.tw/", councilUrl: "https://www.tccc.gov.tw/" },
  { slug: "tainan", name: "臺南市", govName: "臺南市政府", councilName: "臺南市議會", tier: "直轄市", region: "六都", govUrl: "https://www.tainan.gov.tw/", councilUrl: "https://www.tncc.gov.tw/" },
  { slug: "kaohsiung", name: "高雄市", govName: "高雄市政府", councilName: "高雄市議會", tier: "直轄市", region: "六都", govUrl: "https://www.kcg.gov.tw/", councilUrl: "https://www.kcc.gov.tw/" },
  // 北部
  { slug: "keelung", name: "基隆市", govName: "基隆市政府", councilName: "基隆市議會", tier: "市", region: "北部", govUrl: "https://www.klcg.gov.tw/", councilUrl: "https://www.kmc.gov.tw/" },
  { slug: "hsinchu-city", name: "新竹市", govName: "新竹市政府", councilName: "新竹市議會", tier: "市", region: "北部", govUrl: "https://www.hccg.gov.tw/", councilUrl: "https://www.hsinchu-cc.gov.tw/" },
  { slug: "hsinchu-county", name: "新竹縣", govName: "新竹縣政府", councilName: "新竹縣議會", tier: "縣", region: "北部", govUrl: "https://www.hsinchu.gov.tw/", councilUrl: "https://www.hcc.gov.tw/" },
  { slug: "yilan", name: "宜蘭縣", govName: "宜蘭縣政府", councilName: "宜蘭縣議會", tier: "縣", region: "北部", govUrl: "https://www.e-land.gov.tw/", councilUrl: "https://www.ilcc.gov.tw/" },
  // 中部
  { slug: "miaoli", name: "苗栗縣", govName: "苗栗縣政府", councilName: "苗栗縣議會", tier: "縣", region: "中部", govUrl: "https://www.miaoli.gov.tw/", councilUrl: "https://www.mcc.gov.tw/" },
  { slug: "changhua", name: "彰化縣", govName: "彰化縣政府", councilName: "彰化縣議會", tier: "縣", region: "中部", govUrl: "https://www.chcg.gov.tw/", councilUrl: "https://www.chcc.gov.tw/" },
  { slug: "nantou", name: "南投縣", govName: "南投縣政府", councilName: "南投縣議會", tier: "縣", region: "中部", govUrl: "https://www.nantou.gov.tw/", councilUrl: "https://www.ntcc.gov.tw/" },
  { slug: "yunlin", name: "雲林縣", govName: "雲林縣政府", councilName: "雲林縣議會", tier: "縣", region: "中部", govUrl: "https://www.yunlin.gov.tw/", councilUrl: "https://www.ylcc.gov.tw/" },
  // 南部
  { slug: "chiayi-city", name: "嘉義市", govName: "嘉義市政府", councilName: "嘉義市議會", tier: "市", region: "南部", govUrl: "https://www.chiayi.gov.tw/", councilUrl: "https://www.cycc.gov.tw/" },
  { slug: "chiayi-county", name: "嘉義縣", govName: "嘉義縣政府", councilName: "嘉義縣議會", tier: "縣", region: "南部", govUrl: "https://www.cyhg.gov.tw/", councilUrl: "https://www.cyscc.gov.tw/" },
  { slug: "pingtung", name: "屏東縣", govName: "屏東縣政府", councilName: "屏東縣議會", tier: "縣", region: "南部", govUrl: "https://www.pthg.gov.tw/", councilUrl: "https://www.ptcc.gov.tw/" },
  // 東部
  { slug: "hualien", name: "花蓮縣", govName: "花蓮縣政府", councilName: "花蓮縣議會", tier: "縣", region: "東部", govUrl: "https://www.hl.gov.tw/", councilUrl: "https://www.hlcc.gov.tw/" },
  { slug: "taitung", name: "臺東縣", govName: "臺東縣政府", councilName: "臺東縣議會", tier: "縣", region: "東部", govUrl: "https://www.taitung.gov.tw/", councilUrl: "https://www.taitungcc.gov.tw/" },
  // 離島
  { slug: "penghu", name: "澎湖縣", govName: "澎湖縣政府", councilName: "澎湖縣議會", tier: "縣", region: "離島", govUrl: "https://www.penghu.gov.tw/", councilUrl: "https://www.phcc.gov.tw/" },
  { slug: "kinmen", name: "金門縣", govName: "金門縣政府", councilName: "金門縣議會", tier: "縣", region: "離島", govUrl: "https://www.kinmen.gov.tw/", councilUrl: "https://www.kmcc.gov.tw/" },
  { slug: "lienchiang", name: "連江縣", govName: "連江縣政府", councilName: "連江縣議會", tier: "縣", region: "離島", govUrl: "https://www.matsu.gov.tw/", councilUrl: "https://www.mtcc.gov.tw/" },
];

/**
 * 全臺 22 縣市高階幕僚團隊（2026 年現任副市長／副縣長、秘書長與副秘書長）
 * 因應 2025/2026《地方制度法》修正，部分縣市已增置第二席副縣市長與副秘書長
 */
const TW_COUNTY_EXECUTIVES: Record<
  string,
  Array<{ idSuffix: string; title: string; name: string; party: string; note?: string }>
> = {
  // 六都
  taipei: [
    { idSuffix: "vm1", title: "副市長", name: "林奕華", party: "中國國民黨" },
    { idSuffix: "vm2", title: "副市長", name: "張溫德", party: "無黨籍" },
    { idSuffix: "vm3", title: "副市長", name: "李泰興", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "王玉芬", party: "無黨籍" },
  ],
  "new-taipei": [
    { idSuffix: "vm1", title: "副市長", name: "劉和然", party: "中國國民黨" },
    { idSuffix: "vm2", title: "副市長", name: "陳純敬", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "朱惕之", party: "無黨籍" },
  ],
  taoyuan: [
    { idSuffix: "vm1", title: "副市長", name: "蘇俊賓", party: "中國國民黨" },
    { idSuffix: "vm2", title: "副市長", name: "王明鉅", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "金志聿", party: "無黨籍" },
  ],
  taichung: [
    { idSuffix: "vm1", title: "副市長", name: "黃國榮", party: "中國國民黨" },
    { idSuffix: "vm2", title: "副市長", name: "賴淑惠", party: "無黨籍" },
    { idSuffix: "vm3", title: "副市長", name: "鄭照新", party: "中國國民黨" },
    { idSuffix: "sg", title: "秘書長", name: "黃崇典", party: "無黨籍" },
  ],
  tainan: [
    { idSuffix: "vm1", title: "副市長", name: "趙卿惠", party: "民主進步黨" },
    { idSuffix: "vm2", title: "副市長", name: "姜淋煌", party: "無黨籍" },
    { idSuffix: "vm3", title: "代理副市長", name: "殷世熙", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "葉澤山", party: "無黨籍" },
  ],
  kaohsiung: [
    { idSuffix: "vm1", title: "副市長", name: "林欽榮", party: "民主進步黨" },
    { idSuffix: "vm2", title: "副市長", name: "羅達生", party: "無黨籍" },
    { idSuffix: "vm3", title: "副市長", name: "李懷仁", party: "民主進步黨" },
    { idSuffix: "sg", title: "秘書長", name: "王啟川", party: "無黨籍" },
  ],
  // 北部 4 縣市
  keelung: [
    { idSuffix: "vm1", title: "副市長", name: "邱佩琳", party: "台灣民眾黨" },
    { idSuffix: "vm2", title: "副市長", name: "方定安", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "謝孝昆", party: "無黨籍" },
  ],
  "hsinchu-city": [
    { idSuffix: "vm1", title: "副市長", name: "邱臣遠", party: "台灣民眾黨" },
    { idSuffix: "vm2", title: "副市長", name: "林琨瀚", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "張治祥", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "李季縈", party: "無黨籍" },
  ],
  "hsinchu-county": [
    { idSuffix: "vm1", title: "副縣長", name: "陳見賢", party: "中國國民黨" },
    { idSuffix: "vm2", title: "副縣長", name: "徐元棟", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "李安妤", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "陳偉志", party: "無黨籍" },
  ],
  yilan: [
    { idSuffix: "vm1", title: "副縣長（代理縣長）", name: "林茂盛", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "吳志宏", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "李岳儒", party: "無黨籍" },
  ],
  // 中部 4 縣市
  miaoli: [
    { idSuffix: "vm1", title: "副縣長", name: "邱俐俐", party: "無黨籍" },
    { idSuffix: "vm2", title: "副縣長", name: "賴香伶", party: "台灣民眾黨" },
    { idSuffix: "sg", title: "秘書長", name: "陳斌山", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "許滿顯", party: "無黨籍" },
  ],
  changhua: [
    { idSuffix: "vm1", title: "副縣長", name: "周傑", party: "無黨籍" },
    { idSuffix: "vm2", title: "副縣長", name: "林田富", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "賴振溝", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "陳燕慧", party: "無黨籍" },
  ],
  nantou: [
    { idSuffix: "vm1", title: "副縣長", name: "王瑞德", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "李良珠", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "簡育民", party: "無黨籍" },
  ],
  yunlin: [
    { idSuffix: "vm1", title: "副縣長", name: "謝淑亞", party: "中國國民黨" },
    { idSuffix: "vm2", title: "副縣長", name: "陳璧君", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "曾元煌", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "黃凱達", party: "無黨籍" },
  ],
  // 南部 3 縣市
  "chiayi-city": [
    { idSuffix: "vm1", title: "副市長", name: "林瑞彥", party: "無黨籍" },
    { idSuffix: "vm2", title: "副市長", name: "陳永豐", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "許啟明", party: "無黨籍" },
  ],
  "chiayi-county": [
    { idSuffix: "vm1", title: "副縣長", name: "劉培東", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "羅木興", party: "無黨籍" },
  ],
  pingtung: [
    { idSuffix: "vm1", title: "副縣長", name: "黃國榮", party: "無黨籍" },
    { idSuffix: "vm2", title: "副縣長", name: "鄞鳳蘭", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "楊慶哲", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "江國豐", party: "無黨籍" },
  ],
  // 東部 2 縣市
  hualien: [
    { idSuffix: "vm1", title: "副縣長", name: "顏新章", party: "無黨籍" },
    { idSuffix: "vm2", title: "副縣長", name: "饒忠", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "彭偉族", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "鄧子榆", party: "無黨籍" },
  ],
  taitung: [
    { idSuffix: "vm1", title: "副縣長", name: "王志輝", party: "無黨籍" },
    { idSuffix: "vm2", title: "副縣長", name: "林宏義", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "盧協昌", party: "無黨籍" },
  ],
  // 離島 3 縣市
  penghu: [
    { idSuffix: "vm1", title: "副縣長", name: "林皆興", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "蔡淇賢", party: "無黨籍" },
  ],
  kinmen: [
    { idSuffix: "vm1", title: "副縣長", name: "陳祥麟", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "張瑞心", party: "無黨籍" },
    { idSuffix: "dsg", title: "副秘書長", name: "李廣榮", party: "無黨籍" },
  ],
  lienchiang: [
    { idSuffix: "vm1", title: "副縣長", name: "陳冠人", party: "無黨籍" },
    { idSuffix: "sg", title: "秘書長", name: "張龍德", party: "無黨籍" },
  ],
};

/**
 * 針對內政部系統原始圖片為寬幅文宣橫幅（如屏東縣長周春米 725x338 文宣圖）之正面官方肖像覆寫，
 * 避免日後執行 --refresh 時被還原成被裁切的橫幅圖片。
 */
const CURATED_LOCAL_AVATAR_OVERRIDES: Record<string, string> = {
  MYR11201TE0001:
    "https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/%E5%91%A8%E6%98%A5%E7%B1%B3%E7%B8%A3%E9%95%B7.jpg/600px-%E5%91%A8%E6%98%A5%E7%B1%B3%E7%B8%A3%E9%95%B7.jpg",
};

/**
 * 直轄市標準法定一級局處委員會清單（補足人事總處 orglist.csv 未單列之府內一級局處，使六都皆達完整 ~28–30 局處）
 */
const METRO_CORE_BUREAUS = [
  { key: "civil", name: "民政局", title: "局長" },
  { key: "finance", name: "財政局", title: "局長" },
  { key: "education", name: "教育局", title: "局長" },
  { key: "economic", name: "經濟發展局", title: "局長" },
  { key: "public-works", name: "工務局", title: "局長" },
  { key: "transportation", name: "交通局", title: "局長" },
  { key: "social", name: "社會局", title: "局長" },
  { key: "labor", name: "勞動／勞工局", title: "局長" },
  { key: "police", name: "警察局", title: "局長" },
  { key: "health", name: "衛生局", title: "局長" },
  { key: "epa", name: "環境保護局", title: "局長" },
  { key: "urban", name: "都市發展局", title: "局長" },
  { key: "culture", name: "文化局", title: "局長" },
  { key: "fire", name: "消防局", title: "局長" },
  { key: "land", name: "地政局", title: "局長" },
  { key: "tourism", name: "觀光旅遊／傳播局", title: "局長" },
  { key: "agriculture", name: "農業局", title: "局長" },
  { key: "water", name: "水利局", title: "局長" },
  { key: "legal", name: "法務／法制局", title: "局長" },
  { key: "sports", name: "體育／運動局", title: "局長" },
  { key: "information", name: "新聞／資訊局", title: "局長" },
  { key: "secretariat", name: "秘書處", title: "處長" },
  { key: "accounting", name: "主計處", title: "處長" },
  { key: "personnel", name: "人事處", title: "處長" },
  { key: "ethics", name: "政風處", title: "處長" },
  { key: "rdec", name: "研究發展考核委員會", title: "主任委員" },
  { key: "indigenous", name: "原住民族事務委員會", title: "主任委員" },
  { key: "hakka", name: "客家事務委員會", title: "主任委員" },
];

/**
 * 16 縣市政府標準法定內部一級單位（補足人事總處外部附屬機關以外之府內處室）
 */
const COUNTY_CORE_DEPARTMENTS = [
  { key: "civil", name: "民政處", title: "處長" },
  { key: "finance", name: "財政處", title: "處長" },
  { key: "education", name: "教育處", title: "處長" },
  { key: "construction", name: "建設／工務處", title: "處長" },
  { key: "agriculture", name: "農業／產發處", title: "處長" },
  { key: "social", name: "社會處", title: "處長" },
  { key: "labor", name: "勞工／青年處", title: "處長" },
  { key: "land", name: "地政處", title: "處長" },
  { key: "traffic", name: "交通／觀光旅遊處", title: "處長" },
  { key: "urban-water", name: "水利／城鄉發展處", title: "處長" },
  { key: "planning", name: "計畫／綜合規劃處", title: "處長" },
  { key: "admin", name: "行政／新聞處", title: "處長" },
  { key: "accounting", name: "主計處", title: "處長" },
  { key: "personnel", name: "人事處", title: "處長" },
  { key: "ethics", name: "政風處", title: "處長" },
];

interface RawMoiOfficial {
  parentIdKey: string;
  name: string;
  city: string;
  agency: string;
  title: string;
  party: string;
  remotePhotoUrl: string;
  detailUrl: string;
  kind: "mayor" | "councilor";
}

interface MoiDetailRecord {
  electionLabel: string;
  education: string[];
  experience: string[];
  address: string;
  phone: string;
}

interface RawDgpaBureau {
  code: string;
  name: string;
  parentGovName: string;
  address: string;
  phone: string;
}

interface ScrapedBureauLeader {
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

interface ScrapedExecOverride {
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

interface BureauHeadsCacheFile {
  scrapedAt?: string;
  bureauLeaders?: ScrapedBureauLeader[];
  execOverrides?: ScrapedExecOverride[];
}

interface ScrapedTownshipRecord {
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

interface TownshipsCacheFile {
  scrapedAt?: string;
  phase?: string;
  districts?: ScrapedTownshipRecord[];
}

interface LocalSnapshotFile {
  syncedAt: string;
  sources: {
    moiPortal: string;
    dgpaCsv: string;
  };
  stats: {
    totalLocalNodes: number;
    citiesCount: number;
    mayorsCount: number;
    speakersCount: number;
    deputySpeakersCount: number;
    councilorsCount: number;
    localExecsCount: number;
    localBureausCount: number;
    localBureauHeadsCount: number;
    localCaucusGroupsCount: number;
    townshipHubsCount?: number;
    townshipOfficesCount?: number;
    townshipChiefsCount?: number;
    withLocalAvatars: number;
    withTownshipAvatars?: number;
    partyBreakdown: Record<string, number>;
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
    if (!process.env[key]) process.env[key] = val;
  }
}

function normalizeSupabaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function decodeHtmlEntities(str: string): string {
  return str
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("\u3000", "")
    .trim();
}

function stripHtmlTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}

function splitBioEntries(raw: string): string[] {
  if (!raw) return [];
  const items = raw
    .replace(/\r\n/g, "\n")
    .replace(/[。；;\n]+/g, "\n")
    .split("\n")
    .map((s) => s.replace(/^[\d.\s•●・\-、]+/, "").trim())
    .filter((s) => s.length >= 2);
  return Array.from(new Set(items)).slice(0, 12);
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

function parseMoiListPage(
  html: string,
  kind: "mayor" | "councilor",
): RawMoiOfficial[] {
  const blocks = html.split('<div class="block">').slice(1);
  const results: RawMoiOfficial[] = [];

  for (const block of blocks) {
    const nameMatch = block.match(/<div class="caption">\s*<span>([^<]*)<\/span>/i);
    const locateMatch = block.match(/<div class="locate">\s*<span>([^<]*)<\/span>/i);
    const groupMatch = block.match(/<div class="group">\s*<span>([^<]*)<\/span>/i);
    const imgMatch = block.match(/<div class="img">[\s\S]*?<img[^>]+src="([^"]+)"/i);
    const linkMatch = block.match(/<a[^>]+href="([^"]*LocalOfficial_Content\.aspx[^"]*)"/i);
    const posBlock = block.match(/<div class="position">([\s\S]*?)<\/div>/i)?.[1] ?? "";
    const posSpans = [...posBlock.matchAll(/<span>([^<]*)<\/span>/gi)].map((m) =>
      decodeHtmlEntities(m[1]),
    );

    const name = decodeHtmlEntities(nameMatch?.[1] ?? "").replace(/\s+/g, "");
    const city = decodeHtmlEntities(locateMatch?.[1] ?? "").replaceAll("台", "臺");
    if (!name || !city) continue;

    const agency = posSpans[0] ?? "";
    const title = posSpans[1] ?? (kind === "mayor" ? "縣市長" : "議員");
    const rawParty = decodeHtmlEntities(groupMatch?.[1] ?? "無");
    const party = normalizePartyName(rawParty);

    let remotePhotoUrl = (imgMatch?.[1] ?? "").trim();
    if (remotePhotoUrl.startsWith("/")) {
      remotePhotoUrl = `${MOI_BASE}${remotePhotoUrl}`;
    }
    remotePhotoUrl = remotePhotoUrl.replace(/^http:\/\//i, "https://");

    const rawLink = decodeHtmlEntities(linkMatch?.[1] ?? "");
    const detailUrl = rawLink
      ? rawLink.startsWith("http")
        ? rawLink
        : `${MOI_BASE}${rawLink.startsWith("/") ? "" : "/"}${rawLink}`
      : `${MOI_BASE}/LocalOfficial.aspx`;

    const parentIdMatch = detailUrl.match(/_PARENT_ID=([A-Za-z0-9_-]+)/i);
    const parentIdKey =
      parentIdMatch?.[1] ??
      `${kind}-${city}-${name}-${results.length}`.replace(/\s+/g, "");

    results.push({
      parentIdKey,
      name,
      city,
      agency,
      title,
      party,
      remotePhotoUrl,
      detailUrl,
      kind,
    });
  }

  return results;
}

async function fetchAllMoiOfficials(): Promise<RawMoiOfficial[]> {
  console.log("[1/5] 串接內政部民政司「地方公職人員資訊專區」抓取全 22 縣市長與全體議員...");

  const [m6Html, m16Html, c6Html, c16Html] = await Promise.all([
    fetch(MOI_ENDPOINTS.mayors6, { headers: { "User-Agent": USER_AGENT } }).then((r) => r.text()),
    fetch(MOI_ENDPOINTS.mayors16, { headers: { "User-Agent": USER_AGENT } }).then((r) => r.text()),
    fetch(MOI_ENDPOINTS.council6, { headers: { "User-Agent": USER_AGENT } }).then((r) => r.text()),
    fetch(MOI_ENDPOINTS.council16, { headers: { "User-Agent": USER_AGENT } }).then((r) => r.text()),
  ]);

  const mayors = [
    ...parseMoiListPage(m6Html, "mayor"),
    ...parseMoiListPage(m16Html, "mayor"),
  ];
  const councilors = [
    ...parseMoiListPage(c6Html, "councilor"),
    ...parseMoiListPage(c16Html, "councilor"),
  ];

  // 去重（以 parentIdKey 為準）
  const dedup = new Map<string, RawMoiOfficial>();
  for (const item of [...mayors, ...councilors]) {
    if (!dedup.has(item.parentIdKey)) {
      dedup.set(item.parentIdKey, item);
    }
  }

  const all = Array.from(dedup.values());
  console.log(
    `  ✓ 取得內政部現任地方公職人員共 ${all.length} 位（縣市長 ${mayors.length} 位、議會正副議長與議員 ${councilors.length} 位）`,
  );
  return all;
}

function parseMoiDetailHtml(html: string): MoiDetailRecord {
  const sections = html.split('<div class="essay">').slice(1);
  const byCaption = new Map<string, string>();

  for (const sec of sections) {
    const cap = stripHtmlTags(
      sec.match(/<div class="caption">([\s\S]*?)<\/div>/i)?.[1] ?? "",
    );
    const body = stripHtmlTags(
      sec.match(/<div class="p">([\s\S]*?)<\/div>/i)?.[1] ?? "",
    );
    if (cap && body) {
      byCaption.set(cap, body);
    }
  }

  return {
    electionLabel: byCaption.get("選舉年度") ?? byCaption.get("選舉別") ?? "",
    education: splitBioEntries(byCaption.get("學歷") ?? ""),
    experience: splitBioEntries(
      byCaption.get("簡歷") ?? byCaption.get("經歷") ?? "",
    ),
    address: byCaption.get("辦公地址") ?? "",
    phone: byCaption.get("聯絡電話(辦公)") ?? byCaption.get("聯絡電話") ?? "",
  };
}

/**
 * 抓取並快取內政部官方詳情頁（學歷、簡歷、辦公聯絡資訊）
 */
async function fetchMoiDetailsWithCache(
  officials: RawMoiOfficial[],
  forceRefresh: boolean,
): Promise<Map<string, MoiDetailRecord>> {
  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const cachePath = path.join(cacheDir, "moi-details-cache.json");

  const cacheObj: Record<string, MoiDetailRecord> = {};
  if (!forceRefresh && fs.existsSync(cachePath)) {
    try {
      Object.assign(
        cacheObj,
        JSON.parse(fs.readFileSync(cachePath, "utf8")) as Record<
          string,
          MoiDetailRecord
        >,
      );
    } catch {
      // ignore corrupted cache
    }
  }

  const toFetch = officials.filter(
    (o) =>
      o.detailUrl.includes("LocalOfficial_Content.aspx") &&
      !cacheObj[o.parentIdKey],
  );

  console.log(
    `[2/5] 抓取內政部官方學經歷詳情頁（需新抓 ${toFetch.length} 筆、已有快取 ${Object.keys(cacheObj).length} 筆）...`,
  );

  let fetched = 0;
  let failed = 0;
  const queue = [...toFetch];
  const concurrency = 14;

  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;
      try {
        const res = await fetch(item.detailUrl, {
          signal: AbortSignal.timeout(15000),
          headers: { "User-Agent": USER_AGENT },
        });
        if (res.ok) {
          const html = await res.text();
          cacheObj[item.parentIdKey] = parseMoiDetailHtml(html);
          fetched += 1;
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
      if (fetched > 0 && fetched % 200 === 0) {
        console.log(`    ...詳情頁進度：${fetched} / ${toFetch.length}`);
      }
    }
  }

  if (toFetch.length > 0) {
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    fs.writeFileSync(cachePath, JSON.stringify(cacheObj, null, 2), "utf8");
  }

  console.log(`  ✓ 學經歷詳情同步完成：新抓 ${fetched} 筆、失敗 ${failed} 筆`);
  return new Map(Object.entries(cacheObj));
}

async function fetchDgpaLocalBureaus(): Promise<Map<string, RawDgpaBureau[]>> {
  console.log(`[3/5] 抓取人事行政總處 22 縣市政府現行有效一級局處 (${DGPA_CSV_URL})...`);
  const text = await (
    await fetch(DGPA_CSV_URL, {
      signal: AbortSignal.timeout(25000),
      headers: { "User-Agent": USER_AGENT },
    })
  ).text();

  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const activeRows = lines
    .slice(1)
    .map(parseCsvLine)
    .filter((c) => c.length >= 13 && c[12] !== "是");

  const govNameByCode = new Map<string, string>();
  const validGovNames = new Set(TW_22_CITIES.map((c) => c.govName));

  for (const row of activeRows) {
    const normalizedName = row[1].replaceAll("台", "臺");
    if (row[11] === "2" && validGovNames.has(normalizedName)) {
      govNameByCode.set(row[0], normalizedName);
    }
  }

  const byGov = new Map<string, RawDgpaBureau[]>();
  for (const row of activeRows) {
    // 同時比對主管機關代碼與正規化後之主管機關名稱（補足臺北市與 13 個未單列母機關之縣市）
    const parentByCode = govNameByCode.get(row[6]);
    const parentByName = row[7] ? row[7].replaceAll("台", "臺") : "";
    const parentGovName =
      parentByCode ?? (validGovNames.has(parentByName) ? parentByName : "");
    if (!parentGovName) continue;

    const name = row[1];
    if (!/(局|處|委員會|總處)$/.test(name)) continue;
    if (
      /(區公所|鄉公所|鎮公所|市公所|分處|分局|管理處|工程處|風景區|市場處|殯葬|公園路燈|動物保護|動保|家庭暴力|就業服務|停車管理|交通事件|裁決|新建工程|水利工程|衛生工程|養護工程|戶政|地政事務所|家庭教育|採購|稅捐稽徵處.*分處)/.test(
        name,
      )
    ) {
      continue;
    }

    const list = byGov.get(parentGovName) ?? [];
    list.push({
      code: row[0],
      name,
      parentGovName,
      address: row[4] ?? "",
      phone: row[5] ?? "",
    });
    byGov.set(parentGovName, list);
  }

  let total = 0;
  for (const list of byGov.values()) total += list.length;
  console.log(`  ✓ 取得 22 縣市政府官方一級附屬局處共 ${total} 個`);
  return byGov;
}

function detectImageExtension(contentType: string, buffer: Buffer): string | null {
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
  if (ct.includes("jpeg") || ct.includes("jpg")) return ".jpg";
  if (ct.includes("png")) return ".png";
  if (ct.includes("webp")) return ".webp";
  return null;
}

function findCachedLocalAvatar(dir: string, fileKey: string): string | null {
  for (const ext of [".jpg", ".png", ".webp"]) {
    const p = path.join(dir, `${fileKey}${ext}`);
    if (fs.existsSync(p) && fs.statSync(p).size > 500) {
      return `/avatars/local/${fileKey}${ext}`;
    }
  }
  return null;
}

async function cacheLocalOfficialAvatars(
  officials: RawMoiOfficial[],
  forceRefresh: boolean,
): Promise<Map<string, string>> {
  const localDir = path.resolve(process.cwd(), "public", "avatars", "local");
  fs.mkdirSync(localDir, { recursive: true });

  const localPathByKey = new Map<string, string>();
  const toDownload: RawMoiOfficial[] = [];

  for (const item of officials) {
    // 若該公職人員有官方正面肖像覆寫（例如周春米取代內政部寬幅文宣橫幅），一律優先採用覆寫來源
    const effectiveUrl =
      CURATED_LOCAL_AVATAR_OVERRIDES[item.parentIdKey] ?? item.remotePhotoUrl;
    if (!effectiveUrl || !effectiveUrl.startsWith("http")) {
      continue;
    }
    if (!forceRefresh) {
      const cached = findCachedLocalAvatar(localDir, item.parentIdKey);
      if (cached) {
        localPathByKey.set(item.parentIdKey, cached);
        continue;
      }
    }
    toDownload.push({ ...item, remotePhotoUrl: effectiveUrl });
  }

  console.log(
    `[4/5] 快取 22 縣市公職人員大頭照至 public/avatars/local/（需新下載 ${toDownload.length} 張、已快取 ${localPathByKey.size} 張）...`,
  );

  let downloaded = 0;
  let failed = 0;
  const queue = [...toDownload];
  const concurrency = 12;

  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;

      let saved: string | null = null;
      for (let attempt = 1; attempt <= 2; attempt += 1) {
        try {
          const res = await fetch(item.remotePhotoUrl, {
            signal: AbortSignal.timeout(15000),
            headers: {
              "User-Agent": USER_AGENT,
              Accept: "image/webp,image/png,image/jpeg,*/*;q=0.8",
            },
          });
          if (!res.ok) {
            if (attempt < 2) await sleep(400);
            continue;
          }
          const ct = res.headers.get("content-type") ?? "";
          const buf = Buffer.from(await res.arrayBuffer());
          const ext = detectImageExtension(ct, buf);
          if (!ext) break;

          const fileName = `${item.parentIdKey}${ext}`;
          fs.writeFileSync(path.join(localDir, fileName), buf);
          saved = `/avatars/local/${fileName}`;
          break;
        } catch {
          if (attempt < 2) await sleep(400);
        }
      }

      if (saved) {
        localPathByKey.set(item.parentIdKey, saved);
        downloaded += 1;
      } else {
        failed += 1;
      }

      if (downloaded > 0 && downloaded % 200 === 0) {
        console.log(`    ...頭像下載進度：${downloaded} / ${toDownload.length}`);
      }
    }
  }

  if (toDownload.length > 0) {
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  }

  console.log(
    `  ✓ 地方頭像快取完成：新下載 ${downloaded} 張、沿用快取 ${localPathByKey.size - downloaded} 張、無法載入降級 ${failed} 張`,
  );
  return localPathByKey;
}

function makePartySlug(party: string): string {
  const map: Record<string, string> = {
    中國國民黨: "kmt",
    民主進步黨: "dpp",
    台灣民眾黨: "tpp",
    時代力量: "npp",
    台灣基進: "tsp",
    親民黨: "pfp",
    新黨: "np",
    社會民主黨: "sdp",
    台灣綠黨: "gpt",
    台灣團結聯盟: "tsu",
    勞動黨: "lp",
    無黨團結聯盟: "npsu",
    小民參政歐巴桑聯盟: "obsn",
    台灣維新: "tw-renew",
    中華統一促進黨: "cupp",
    正神名黨: "zsm",
    無黨籍: "ind",
  };
  if (map[party]) return map[party];
  let hash = 2166136261;
  for (let i = 0; i < party.length; i += 1) {
    hash ^= party.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `p-${(hash >>> 0).toString(36)}`;
}

function loadBureauHeadsCache(): {
  bureauLeaders: ScrapedBureauLeader[];
  execOverrides: ScrapedExecOverride[];
} {
  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  const cacheFiles = [
    path.join(cacheDir, "local-bureau-heads.json"),
    path.join(cacheDir, "five-metros-bureau-heads.json"),
    path.join(cacheDir, "batch1-counties-bureau-heads.json"),
    path.join(cacheDir, "batch2-counties-bureau-heads.json"),
    path.join(cacheDir, "batch3-counties-bureau-heads.json"),
    path.join(cacheDir, "local-bureau-deputies.json"),
  ];

  const bureauLeaders: ScrapedBureauLeader[] = [];
  const execOverrides: ScrapedExecOverride[] = [];
  const seenLeaderKey = new Set<string>();

  for (const cachePath of cacheFiles) {
    if (!fs.existsSync(cachePath)) continue;
    try {
      const parsed = JSON.parse(
        fs.readFileSync(cachePath, "utf8"),
      ) as BureauHeadsCacheFile;
      if (Array.isArray(parsed.bureauLeaders)) {
        for (const item of parsed.bureauLeaders) {
          const key = `${item.citySlug}:${item.bureauName}:${item.name}`;
          if (seenLeaderKey.has(key)) continue;
          seenLeaderKey.add(key);
          bureauLeaders.push(item);
        }
      }
      if (Array.isArray(parsed.execOverrides)) {
        execOverrides.push(...parsed.execOverrides);
      }
    } catch {
      // ignore corrupted cache
    }
  }

  return { bureauLeaders, execOverrides };
}

function loadTownshipsCache(): ScrapedTownshipRecord[] {
  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  const cacheFiles = [
    path.join(cacheDir, "townships-metros.json"),
    path.join(cacheDir, "townships-counties.json"),
  ];
  const districts: ScrapedTownshipRecord[] = [];
  const seenKey = new Set<string>();

  for (const cachePath of cacheFiles) {
    if (!fs.existsSync(cachePath)) continue;
    try {
      const parsed = JSON.parse(
        fs.readFileSync(cachePath, "utf8"),
      ) as TownshipsCacheFile;
      if (Array.isArray(parsed.districts)) {
        for (const item of parsed.districts) {
          const key = `${item.citySlug}:${item.districtSlug}`;
          if (seenKey.has(key)) continue;
          seenKey.add(key);
          districts.push(item);
        }
      }
    } catch {
      // ignore corrupted cache
    }
  }
  return districts;
}

/**
 * 下載並快取鄉鎮市區長官方正面獨照至 public/avatars/townships/
 * 嚴格驗證像素尺寸與長寬比（過濾過小圖示或寬幅文宣橫幅 ratio >= 1.65）
 */
async function cacheTownshipAvatars(
  districts: ScrapedTownshipRecord[],
  forceRefresh: boolean,
): Promise<Map<string, string>> {
  const townshipsDir = path.resolve(process.cwd(), "public", "avatars", "townships");
  fs.mkdirSync(townshipsDir, { recursive: true });

  const localPathByKey = new Map<string, string>();
  const toDownload: Array<{ fileKey: string; remoteUrl: string }> = [];

  for (const d of districts) {
    if (!d.remotePhotoUrl || !d.remotePhotoUrl.startsWith("http")) continue;
    const fileKey = `dhead-${d.citySlug}-${d.districtSlug}`;
    if (!forceRefresh) {
      let cached = "";
      for (const ext of [".jpg", ".jpeg", ".png", ".webp"]) {
        const full = path.join(townshipsDir, `${fileKey}${ext}`);
        if (fs.existsSync(full) && fs.statSync(full).size > 200) {
          cached = `/avatars/townships/${fileKey}${ext}`;
          break;
        }
      }
      if (cached) {
        localPathByKey.set(fileKey, cached);
        continue;
      }
    }
    toDownload.push({ fileKey, remoteUrl: d.remotePhotoUrl });
  }

  let downloaded = 0;
  let skippedInvalid = 0;
  const queue = [...toDownload];
  const concurrency = 10;

  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;
      try {
        const res = await fetch(item.remoteUrl, {
          signal: AbortSignal.timeout(15000),
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "image/webp,image/png,image/jpeg,*/*;q=0.8",
          },
        });
        if (!res.ok) continue;
        const ct = res.headers.get("content-type") ?? "";
        const buf = Buffer.from(await res.arrayBuffer());
        const ext = detectImageExtension(ct, buf);
        if (!ext) continue;

        const dims = getBufferImageDims(buf);
        if (dims) {
          const ratio = dims.width / dims.height;
          if (dims.width < 70 || dims.height < 70 || ratio >= 1.65 || ratio <= 0.35) {
            skippedInvalid += 1;
            continue;
          }
        }

        const fileName = `${item.fileKey}${ext}`;
        fs.writeFileSync(path.join(townshipsDir, fileName), buf);
        localPathByKey.set(item.fileKey, `/avatars/townships/${fileName}`);
        downloaded += 1;
      } catch {
        // 下載失敗維持空字串，由前端優雅降級為姓名首字徽章
      }
    }
  }

  if (toDownload.length > 0) {
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  }

  if (districts.length > 0) {
    console.log(
      `  ✓ 鄉鎮市區長頭像快取完成 (public/avatars/townships/)：新下載 ${downloaded} 張、沿用快取 ${localPathByKey.size - downloaded} 張、過濾非肖像圖 ${skippedInvalid} 張`,
    );
  }
  return localPathByKey;
}

function makeStableSlug(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function getBufferImageDims(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 24) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buf.readUInt16BE(i + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

/**
 * 下載並快取地方局處正副首長與縣市高階幕僚官方大頭照至 public/avatars/local/
 * 自動驗證圖片像素尺寸（過濾過小圖示或寬幅文宣橫幅 ratio >= 1.65）
 */
async function cacheExtraLocalAvatars(
  items: Array<{ fileKey: string; remoteUrl: string }>,
  forceRefresh: boolean,
): Promise<Map<string, string>> {
  const localDir = path.resolve(process.cwd(), "public", "avatars", "local");
  fs.mkdirSync(localDir, { recursive: true });

  const localPathByKey = new Map<string, string>();
  const toDownload: Array<{ fileKey: string; remoteUrl: string }> = [];

  for (const item of items) {
    if (!item.remoteUrl || !item.remoteUrl.startsWith("http")) continue;
    if (!forceRefresh) {
      const cached = findCachedLocalAvatar(localDir, item.fileKey);
      if (cached) {
        localPathByKey.set(item.fileKey, cached);
        continue;
      }
    }
    toDownload.push(item);
  }

  let downloaded = 0;
  let skippedInvalid = 0;
  const queue = [...toDownload];
  const concurrency = 10;

  async function worker() {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;
      try {
        const res = await fetch(item.remoteUrl, {
          signal: AbortSignal.timeout(15000),
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "image/webp,image/png,image/jpeg,*/*;q=0.8",
          },
        });
        if (!res.ok) continue;
        const ct = res.headers.get("content-type") ?? "";
        const buf = Buffer.from(await res.arrayBuffer());
        const ext = detectImageExtension(ct, buf);
        if (!ext) continue;

        const dims = getBufferImageDims(buf);
        if (dims) {
          const ratio = dims.width / dims.height;
          if (dims.width < 70 || dims.height < 70 || ratio >= 1.65 || ratio <= 0.35) {
            skippedInvalid += 1;
            continue;
          }
        }

        const fileName = `${item.fileKey}${ext}`;
        fs.writeFileSync(path.join(localDir, fileName), buf);
        localPathByKey.set(item.fileKey, `/avatars/local/${fileName}`);
        downloaded += 1;
      } catch {
        // 下載失敗維持空字串，前端優雅降級為姓名首字徽章
      }
    }
  }

  if (toDownload.length > 0) {
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  }

  if (items.length > 0) {
    console.log(
      `  ✓ 局處首長／高階幕僚頭像快取完成：新下載 ${downloaded} 張、沿用快取 ${localPathByKey.size - downloaded} 張、過濾非肖像圖 ${skippedInvalid} 張`,
    );
  }
  return localPathByKey;
}

function normalizeBureauMatchName(name: string): string {
  return name
    .replaceAll("臺", "台")
    .replace(/^(臺北市政府|新北市政府|桃園市政府|臺中市政府|臺南市政府|高雄市政府|[\u4e00-\u9fa5]{2,3}(?:縣|市)政府)/, "")
    .replace(/^(臺北市|新北市|桃園市|臺中市|臺南市|高雄市|[\u4e00-\u9fa5]{2,3}(?:縣|市))/, "")
    .replace(/\s+/g, "")
    .trim();
}

function bureauNamesMatch(cardShortName: string, scrapedBureauName: string): boolean {
  const a = normalizeBureauMatchName(cardShortName);
  const b = normalizeBureauMatchName(scrapedBureauName);
  if (!a || !b) return false;
  if (a === b) return true;

  // 處理複合名稱如「勞動／勞工局」「交通／觀光旅遊處」「建設／工務處」「行政／新聞處」「水利／城鄉發展處」
  const aParts = a.split("／").map((p) => p.replace(/(局|處|委員會|總處)$/, ""));
  const bClean = b.replace(/(局|處|委員會|總處)$/, "");

  // 精準子名稱比對優先（避免不同獨立局處互相誤併，如 交通局 vs 觀光傳播局 vs 資訊局）
  const aliasGroups: string[][] = [
    ["財稅", "財政稅務", "地方稅務", "稅務", "稅捐稽徵"],
    ["環保", "環境保護"],
    ["交旅", "交通旅遊", "觀光旅遊", "觀光傳播", "觀光", "工商旅遊"],
    ["勞工", "勞動", "勞動暨青年發展"],
    ["產發", "產業發展", "經濟發展", "經發"],
    ["原民", "原住民族", "原住民", "原住民族事務", "原住民族行政"],
    ["客家", "客家事務"],
    ["研考", "研究發展考核", "行政暨研考", "綜合規劃", "計畫", "智慧城鄉發展"],
    ["工務", "建設"],
    ["體育", "運動", "運動發展"],
    ["新聞", "新聞及國際關係", "傳播暨國際事務"],
    ["都發", "都市發展", "城鄉發展", "城鄉"],
    ["水利", "水利資源", "水務"],
    ["法務", "法制"],
    ["數位", "數位發展", "資訊"],
  ];

  for (const part of aParts) {
    if (part.length >= 2 && (bClean === part || bClean.includes(part) || part.includes(bClean))) {
      return true;
    }
    for (const grp of aliasGroups) {
      const aIn = grp.some((g) => part === g);
      const bIn = grp.some((g) => bClean === g);
      if (aIn && bIn) return true;
    }
  }
  return false;
}

function buildLocalNodes(
  officials: RawMoiOfficial[],
  detailsByKey: Map<string, MoiDetailRecord>,
  avatarByKey: Map<string, string>,
  bureausByGov: Map<string, RawDgpaBureau[]>,
  scrapedBureauLeaders: ScrapedBureauLeader[],
  scrapedExecOverrides: ScrapedExecOverride[],
  extraAvatarByKey: Map<string, string>,
  scrapedTownships: ScrapedTownshipRecord[],
  townshipAvatarByKey: Map<string, string>,
): { nodes: GovOfficialNode[]; stats: LocalSnapshotFile["stats"] } {
  const nodes: GovOfficialNode[] = [];

  // 地方自治根節點（掛於總統府下 Level 1；前端切換至「地方 22 縣市」視圖時作為頂層根節點）
  nodes.push({
    id: "local-gov-hub",
    parentId: "president",
    agencyCode: "LOCAL-TW-22",
    agencyName: "中華民國地方自治機關（22縣市）",
    shortName: "地方 22 縣市",
    title: "6 直轄市・16 縣市政府與議會",
    leaderName: "全臺 22 縣市地方架構",
    party: "無黨籍",
    level: 1,
    rankTier: "地方自治總覽",
    termLabel: "第4屆直轄市／第20屆縣市",
    education: ["涵蓋全臺 6 個直轄市與 16 個縣市之行政與立法雙軌自治機關"],
    experience: [
      "點擊任一縣市節點展開該縣市政府（首長、幕僚與一級局處）與縣市議會（正副議長、各政黨黨團與全體議員）",
      "資料同步自內政部民政司「地方公職人員資訊專區」與人事行政總處機關代碼檔",
    ],
    photoUrl: "",
    officialSourceUrl: "https://www.moi.gov.tw/LocalOfficial.aspx?n=578&TYP=KND0004",
    category: "地方政府",
    dataSource: "moi.gov.tw",
  });

  let mayorsCount = 0;
  let speakersCount = 0;
  let deputySpeakersCount = 0;
  let councilorsCount = 0;
  let localExecsCount = 0;
  let localBureausCount = 0;
  let localBureauHeadsCount = 0;
  let localCaucusGroupsCount = 0;
  let townshipHubsCount = 0;
  let townshipOfficesCount = 0;
  let townshipChiefsCount = 0;
  const partyBreakdown: Record<string, number> = {};

  const trackParty = (party: string) => {
    partyBreakdown[party] = (partyBreakdown[party] ?? 0) + 1;
  };

  for (const city of TW_22_CITIES) {
    const cityOfficials = officials.filter((o) => o.city === city.name);
    const mayor =
      cityOfficials.find((o) => o.kind === "mayor") ??
      cityOfficials.find((o) => /(市長|縣長)/.test(o.title));
    const speaker = cityOfficials.find((o) => o.title === "議長");
    const deputySpeaker = cityOfficials.find((o) => o.title === "副議長");
    const members = cityOfficials.filter(
      (o) =>
        o.kind === "councilor" &&
        o.title !== "議長" &&
        o.title !== "副議長",
    );

    const mayorDetail = mayor ? detailsByKey.get(mayor.parentIdKey) : undefined;
    const mayorAvatar = mayor ? (avatarByKey.get(mayor.parentIdKey) ?? "") : "";
    const mayorParty = mayor?.party ?? "無黨籍";
    const mayorName = mayor?.name ?? `${city.name}首長`;
    // 屆次與任期年份：由內政部縣市長編號（MYR+民國年）推算，換屆（如 2026 九合一選舉後）自動切換，不需手動改碼
    const mayorRocYear = Number(
      mayor?.parentIdKey.match(/^MYR(\d{3})/)?.[1] ?? "111",
    );
    const cycleIndex = Math.max(
      0,
      Math.floor((mayorRocYear + 1911 - 2022) / 4),
    );
    const cycleStartYear = 2022 + cycleIndex * 4;
    const termLabel =
      city.tier === "直轄市"
        ? `第${4 + cycleIndex}屆（${cycleStartYear}–${cycleStartYear + 4}）`
        : `第${20 + cycleIndex}屆（${cycleStartYear}–${cycleStartYear + 4}）`;

    const totalSeats =
      members.length + (speaker ? 1 : 0) + (deputySpeaker ? 1 : 0);

    // Level 2：縣市總覽節點
    const cityNodeId = `local-city-${city.slug}`;
    nodes.push({
      id: cityNodeId,
      parentId: "local-gov-hub",
      agencyCode: `CITY-${city.slug.toUpperCase()}`,
      agencyName: `${city.name}（${city.region}・${city.tier}）`,
      shortName: city.name,
      title: `政府與議會（議會 ${totalSeats} 席）`,
      leaderName: `${city.name}・${mayorName}`,
      party: mayorParty,
      level: 2,
      rankTier: `${city.tier}地方自治`,
      termLabel,
      education:
        mayorDetail && mayorDetail.education.length > 0
          ? mayorDetail.education
          : [`${city.name}行政與立法雙軌地方自治架構`],
      experience: [
        `行政機關：${city.govName}（${mayor?.title ?? "首長"} ${mayorName}）`,
        `立法機關：${city.councilName}（議長 ${speaker?.name ?? "—"}、副議長 ${deputySpeaker?.name ?? "—"}，共 ${totalSeats} 席）`,
      ],
      photoUrl: mayorAvatar,
      officialSourceUrl: city.govUrl,
      category: "地方政府",
      dataSource: "moi.gov.tw",
      note: `點擊展開「${city.govName}」與「${city.councilName}」雙軌組織`,
    });

    // =========================================================================
    // 軌一：縣市政府（縣市長 + 副首長/秘書長 + 一級局處）
    // =========================================================================
    const govNodeId = `local-gov-${city.slug}`;
    if (mayor) {
      mayorsCount += 1;
      trackParty(mayorParty);
    }
    nodes.push({
      id: govNodeId,
      parentId: cityNodeId,
      agencyCode: `GOV-${city.slug.toUpperCase()}`,
      agencyName: city.govName,
      shortName: city.govName,
      title: mayor?.title || (city.tier === "縣" ? "縣長" : "市長"),
      leaderName: mayorName,
      party: mayorParty,
      level: 3,
      rankTier: `${city.tier}首長`,
      termLabel,
      education:
        mayorDetail && mayorDetail.education.length > 0
          ? mayorDetail.education
          : ["詳見內政部地方公職人員資訊專區"],
      experience:
        mayorDetail && mayorDetail.experience.length > 0
          ? mayorDetail.experience
          : [`現任${city.govName}${mayor?.title ?? "首長"}`],
      photoUrl: mayorAvatar,
      officialSourceUrl: mayor?.detailUrl || city.govUrl,
      category: "地方政府",
      dataSource: "moi.gov.tw",
      note: [
        mayorDetail?.address ? `地址：${mayorDetail.address}` : "",
        mayorDetail?.phone ? `電話：${mayorDetail.phone}` : "",
      ]
        .filter(Boolean)
        .join("｜"),
    });

    // 全臺 22 縣市高階幕僚（副市長／副縣長、秘書長、副秘書長，合併官網即時抓取之學經歷與大頭照）
    const countyExecs = TW_COUNTY_EXECUTIVES[city.slug] ?? [];
    for (const exec of countyExecs) {
      const override = scrapedExecOverrides.find(
        (o) =>
          o.citySlug === city.slug &&
          (o.name === exec.name || o.idSuffix === exec.idSuffix),
      );
      const execNodeId = `local-exec-${city.slug}-${exec.idSuffix}`;
      const avatarKey = `exec-${city.slug}-${exec.idSuffix}`;
      const execAvatar = extraAvatarByKey.get(avatarKey) ?? "";

      localExecsCount += 1;
      trackParty(exec.party);
      nodes.push({
        id: execNodeId,
        parentId: govNodeId,
        agencyCode: `EXEC-${city.slug.toUpperCase()}-${exec.idSuffix.toUpperCase()}`,
        agencyName: city.govName,
        shortName: `${city.name}${exec.title}`,
        title: exec.title,
        leaderName: override?.name || exec.name,
        party: exec.party,
        level: 4,
        rankTier: city.tier === "直轄市" ? "直轄市高階幕僚" : "縣市高階幕僚",
        termLabel,
        education:
          override && override.education.length > 0
            ? override.education
            : [`${city.govName}高階政務／事務幕僚`],
        experience:
          override && override.experience.length > 0
            ? override.experience
            : [`現任${city.govName}${exec.title}`],
        photoUrl: execAvatar,
        officialSourceUrl: override?.officialSourceUrl || city.govUrl,
        category: "地方政府",
        dataSource: override ? "official_web" : "moi.gov.tw",
        note: exec.note,
      });
    }

    // 縣市政府一級局處（維持原有可展開／收合機關名片，不把局處名片取代成人名；再於局處底下掛載一位或多位首長子節點）
    const dgpaBureaus = bureausByGov.get(city.govName) ?? [];
    const addedBureauNames = new Set<string>();
    const cityBureauCards: Array<{ node: GovOfficialNode; shortName: string }> = [];

    for (const b of dgpaBureaus) {
      const shortName = b.name.replace(city.govName, "").trim() || b.name;
      if (addedBureauNames.has(shortName)) continue;
      addedBureauNames.add(shortName);
      localBureausCount += 1;

      const headTitle = b.name.endsWith("委員會")
        ? "主任委員"
        : b.name.endsWith("處")
          ? "處長"
          : "局長";

      const bureauNode: GovOfficialNode = {
        id: `local-bureau-${city.slug}-${b.code.toLowerCase()}`,
        parentId: govNodeId,
        agencyCode: b.code,
        agencyName: b.name,
        shortName,
        title: `一級局處（${headTitle}）`,
        leaderName: shortName,
        party: "無黨籍",
        level: 4,
        rankTier: "地方一級局處",
        education: [`人事總處官方機關代碼：${b.code}`],
        experience: [
          `隸屬機關：${city.govName}`,
          ...(b.address ? [`機關地址：${b.address}`] : []),
          ...(b.phone ? [`聯絡電話：${b.phone}`] : []),
        ],
        photoUrl: "",
        officialSourceUrl: city.govUrl,
        category: "地方局處",
        dataSource: "data.gov.tw/dataset/7307",
      };
      nodes.push(bureauNode);
      cityBureauCards.push({ node: bureauNode, shortName });
    }

    // 直轄市補足人事總處未單列之府內法定一級局處（如臺北市、臺中市、臺南市之府內局處）
    if (city.tier === "直轄市") {
      for (const b of METRO_CORE_BUREAUS) {
        const keywords = b.name
          .split("／")
          .map((part) => part.slice(0, 2));
        const exists = Array.from(addedBureauNames).some((n) =>
          keywords.some((kw) => n.includes(kw)),
        );
        if (exists) continue;
        addedBureauNames.add(b.name);
        localBureausCount += 1;

        const bureauNode: GovOfficialNode = {
          id: `local-metro-dept-${city.slug}-${b.key}`,
          parentId: govNodeId,
          agencyCode: `MDEPT-${city.slug.toUpperCase()}-${b.key.toUpperCase()}`,
          agencyName: `${city.govName}${b.name}`,
          shortName: b.name,
          title: `一級局處（${b.title}）`,
          leaderName: b.name,
          party: "無黨籍",
          level: 4,
          rankTier: "直轄市一級局處",
          education: [`依《地方行政機關組織準則》設置之${city.govName}一級局處`],
          experience: [`隸屬機關：${city.govName}`],
          photoUrl: "",
          officialSourceUrl: city.govUrl,
          category: "地方局處",
          dataSource: "moi.gov.tw",
        };
        nodes.push(bureauNode);
        cityBureauCards.push({ node: bureauNode, shortName: b.name });
      }
    }

    // 16 縣市政府補足法定府內一級單位（民政、財政、教育、工務、農業、社會、勞工、地政、交旅、水利、計畫、行政、主計、人事、政風）
    if (city.tier !== "直轄市") {
      for (const dept of COUNTY_CORE_DEPARTMENTS) {
        const keywords = dept.name
          .split("／")
          .map((part) => part.slice(0, 2));
        const exists = Array.from(addedBureauNames).some((n) =>
          keywords.some((kw) => n.includes(kw)),
        );
        if (exists) continue;
        addedBureauNames.add(dept.name);
        localBureausCount += 1;

        const bureauNode: GovOfficialNode = {
          id: `local-dept-${city.slug}-${dept.key}`,
          parentId: govNodeId,
          agencyCode: `DEPT-${city.slug.toUpperCase()}-${dept.key.toUpperCase()}`,
          agencyName: `${city.govName}${dept.name}`,
          shortName: dept.name,
          title: `府內一級單位（${dept.title}）`,
          leaderName: dept.name,
          party: "無黨籍",
          level: 4,
          rankTier: "縣市府內一級單位",
          education: [`依《地方行政機關組織準則》設置之${city.govName}一級單位`],
          experience: [`隸屬機關：${city.govName}`],
          photoUrl: "",
          officialSourceUrl: city.govUrl,
          category: "地方局處",
          dataSource: "moi.gov.tw",
        };
        nodes.push(bureauNode);
        cityBureauCards.push({ node: bureauNode, shortName: dept.name });
      }
    }

    // 在各局處名片底下掛載正副首長子節點（支援 1 位或多位首長如處長／局長、副處長／副局長，保留局處名片展開／收合結構）
    const cityScrapedLeaders = scrapedBureauLeaders.filter(
      (l) => l.citySlug === city.slug,
    );
    const leadersByBureauId = new Map<string, ScrapedBureauLeader[]>();

    for (const leader of cityScrapedLeaders) {
      // 優先精準名稱命中，其次才走別名比對（避免不同獨立局處誤掛在同一卡片下）
      const normScraped = normalizeBureauMatchName(leader.bureauName);
      let targetCard =
        cityBureauCards.find(
          (card) => normalizeBureauMatchName(card.shortName) === normScraped,
        ) ??
        cityBureauCards.find((card) =>
          bureauNamesMatch(card.shortName, leader.bureauName),
        );

      // 若該縣市特有之一級局處（例如屏東客家事務處、臺北兵役局／青年局）尚未列於上方預設清單，
      // 先建立該局處本身的可展開名片，再將正副首長掛在該局處底下
      if (!targetCard) {
        const cleanShort = normalizeBureauMatchName(leader.bureauName) || leader.bureauName;
        const extraKey = makeStableSlug(`${city.slug}-${cleanShort}`);
        const headTitle = cleanShort.endsWith("委員會")
          ? "主任委員"
          : cleanShort.endsWith("處")
            ? "處長"
            : "局長";

        const extraBureauNode: GovOfficialNode = {
          id: `local-dept-${city.slug}-x-${extraKey}`,
          parentId: govNodeId,
          agencyCode: `XDEPT-${city.slug.toUpperCase()}-${extraKey.toUpperCase()}`,
          agencyName: `${city.govName}${cleanShort}`,
          shortName: cleanShort,
          title: `一級局處（${headTitle}）`,
          leaderName: cleanShort,
          party: "無黨籍",
          level: 4,
          rankTier: "地方一級局處",
          education: [`${city.govName}官方設置之一級局處`],
          experience: [`隸屬機關：${city.govName}`],
          photoUrl: "",
          officialSourceUrl: leader.officialSourceUrl || city.govUrl,
          category: "地方局處",
          dataSource: "official_web",
        };
        nodes.push(extraBureauNode);
        localBureausCount += 1;
        targetCard = { node: extraBureauNode, shortName: cleanShort };
        cityBureauCards.push(targetCard);
      }

      const arr = leadersByBureauId.get(targetCard.node.id) ?? [];
      if (!arr.some((x) => x.name === leader.name)) {
        arr.push(leader);
        leadersByBureauId.set(targetCard.node.id, arr);
      }
    }

    for (const card of cityBureauCards) {
      const attached = leadersByBureauId.get(card.node.id);
      if (!attached || attached.length === 0) continue;

      // 正首長優先排前面，副首長排後面
      attached.sort((a, b) => {
        const aDep = a.title.includes("副") ? 1 : 0;
        const bDep = b.title.includes("副") ? 1 : 0;
        return aDep - bDep;
      });

      card.node.title = `一級局處（${attached.length} 位首長・點擊展開）`;
      card.node.note = `點擊展開檢視${card.node.shortName}正副首長名單：${attached
        .map((x) => `${x.title} ${x.name}`)
        .join("、")}`;

      attached.forEach((leader, idx) => {
        const slug = makeStableSlug(`${city.slug}-${leader.bureauName}-${leader.name}`);
        const avatarKey = `bhead-${city.slug}-${slug}`;
        const photoUrl = extraAvatarByKey.get(avatarKey) ?? "";
        localBureauHeadsCount += 1;
        trackParty(leader.party);

        nodes.push({
          id: `local-bhead-${city.slug}-${slug}-${idx + 1}`,
          parentId: card.node.id,
          agencyCode: `BHEAD-${city.slug.toUpperCase()}-${slug.toUpperCase()}-${idx + 1}`,
          agencyName: card.node.agencyName,
          shortName: `${card.shortName}${leader.title}`,
          title: leader.title,
          leaderName: leader.name,
          party: leader.party || "無黨籍",
          level: 5,
          rankTier: leader.title.includes("副")
            ? "地方局處副首長"
            : "地方局處首長",
          termLabel,
          education:
            leader.education.length > 0
              ? leader.education
              : [`詳見${city.govName}官方首長專區`],
          experience:
            leader.experience.length > 0
              ? leader.experience
              : [`現任${card.node.agencyName}${leader.title}`],
          photoUrl,
          officialSourceUrl: leader.officialSourceUrl || city.govUrl,
          category: "地方局處",
          dataSource: "official_web",
          note: leader.note,
        });
      });
    }

    // -------------------------------------------------------------------------
    // Phase 4：所屬鄉鎮市區公所獨立預設收合分組（第 4 層分組 -> 第 5 層區公所名片 -> 第 6 層現任區長）
    // -------------------------------------------------------------------------
    const cityTownships = scrapedTownships.filter((t) => t.citySlug === city.slug);
    if (cityTownships.length > 0) {
      const hubNodeId = `local-districts-${city.slug}`;
      const isMetro = city.tier === "直轄市";
      const isProvincialCity = city.tier === "市";
      const isDistrictCity = isMetro || isProvincialCity;
      const indigenousList = cityTownships
        .filter((t) => t.isIndigenous)
        .map((t) => t.districtName);
      townshipHubsCount += 1;

      nodes.push({
        id: hubNodeId,
        parentId: govNodeId,
        agencyCode: `DISTHUB-${city.slug.toUpperCase()}`,
        agencyName: isDistrictCity
          ? `${city.govName}所屬區公所`
          : `${city.govName}所屬鄉鎮市公所`,
        shortName: isDistrictCity
          ? `所屬區公所（${cityTownships.length} 區）`
          : `所屬鄉鎮市公所（${cityTownships.length} 處）`,
        title: isMetro
          ? `直轄市區公所分組（${cityTownships.length} 區・點擊展開）`
          : isProvincialCity
            ? `省轄市區公所分組（${cityTownships.length} 區・點擊展開）`
            : `鄉鎮市公所分組（${cityTownships.length} 鄉鎮市・點擊展開）`,
        leaderName: isDistrictCity
          ? `所屬 ${cityTownships.length} 個區公所`
          : `所屬 ${cityTownships.length} 個鄉鎮市公所`,
        party: "無黨籍",
        level: 4,
        rankTier: "鄉鎮市區行政分組",
        termLabel,
        education: [
          isMetro
            ? `直轄市區公所為市政府派出機關（官派區長）；山地原住民區依法為地方自治團體（民選區長）`
            : isProvincialCity
              ? `省轄市區公所為市政府派出機關，區長由市長依法任免（官派）`
              : `縣轄鄉、鎮、縣轄市公所為地方自治團體，首長由公民直選產生`,
        ],
        experience: [
          `轄下行政區（共 ${cityTownships.length} ${isDistrictCity ? "區" : "鄉鎮市"}）：${cityTownships.map((t) => t.districtName).join("、")}`,
          ...(indigenousList.length > 0
            ? [
                isMetro
                  ? `其中山地原住民區（民選區長）：${indigenousList.join("、")}`
                  : `其中山地原住民鄉（民選鄉長）：${indigenousList.join("、")}`,
              ]
            : []),
        ],
        photoUrl: "",
        officialSourceUrl: city.govUrl,
        category: "地方局處",
        dataSource: "moi.gov.tw",
        note: isDistrictCity
          ? `預設收合分組，點擊展開檢視${city.name}全數 ${cityTownships.length} 個區公所與現任區長`
          : `預設收合分組，點擊展開檢視${city.name}全數 ${cityTownships.length} 個鄉鎮市公所與現任首長`,
      });

      for (const dist of cityTownships) {
        const officeNodeId = `local-district-${city.slug}-${dist.districtSlug}`;
        townshipOfficesCount += 1;

        const officeTitle = isMetro
          ? dist.isIndigenous
            ? "山地原住民區公所（民選區長・點擊展開）"
            : dist.chiefName
              ? "區公所（官派區長・點擊展開）"
              : "區公所"
          : isProvincialCity
            ? "省轄市區公所（官派區長・點擊展開）"
            : dist.isIndigenous
              ? `山地原住民鄉公所（民選${dist.chiefTitle || "鄉長"}・點擊展開）`
              : `鄉鎮市公所（民選${dist.chiefTitle || "首長"}・點擊展開）`;

        const officeRankTier = isMetro
          ? dist.isIndigenous
            ? "山地原住民區公所"
            : "直轄市區公所"
          : isProvincialCity
            ? "省轄市區公所"
            : dist.isIndigenous
              ? "山地原住民鄉公所"
              : "縣轄鄉鎮市公所";

        const officeEdu = isMetro
          ? dist.isIndigenous
            ? `${city.name}山地原住民地方自治機關`
            : `${city.govName}派出機關`
          : isProvincialCity
            ? `${city.govName}派出機關`
            : dist.isIndigenous
              ? `${city.name}山地原住民地方自治機關`
              : `${city.name}地方自治機關`;

        const chiefRankTier = isMetro
          ? dist.isIndigenous
            ? "山地原住民區區長"
            : "直轄市區長"
          : isProvincialCity
            ? "省轄市區長"
            : dist.isIndigenous
              ? "山地原住民鄉鄉長"
              : dist.chiefTitle === "市長"
                ? "縣轄市市長"
                : dist.chiefTitle === "鎮長"
                  ? "鎮長"
                  : "鄉長";

        nodes.push({
          id: officeNodeId,
          parentId: hubNodeId,
          agencyCode: `DIST-${city.slug.toUpperCase()}-${dist.districtSlug.toUpperCase()}`,
          agencyName: dist.officeName,
          shortName: `${dist.districtName}公所`,
          title: officeTitle,
          leaderName: `${dist.districtName}公所`,
          party: "無黨籍",
          level: 5,
          rankTier: officeRankTier,
          termLabel,
          education: [officeEdu],
          experience: [
            `隸屬機關：${city.govName}`,
            ...(dist.chiefName ? [`現任${dist.chiefTitle || "首長"}：${dist.chiefName}`] : []),
            ...(dist.address ? [`公所地址：${dist.address}`] : []),
            ...(dist.phone ? [`聯絡電話：${dist.phone}`] : []),
          ],
          photoUrl: "",
          officialSourceUrl: dist.officeUrl || dist.officialSourceUrl || city.govUrl,
          category: "地方局處",
          dataSource: "moi.gov.tw",
          note: dist.chiefName
            ? `點擊展開檢視${dist.officeName}現任${dist.chiefTitle} ${dist.chiefName}`
            : undefined,
        });

        if (dist.chiefName) {
          const avatarKey = `dhead-${city.slug}-${dist.districtSlug}`;
          const photoUrl = townshipAvatarByKey.get(avatarKey) ?? "";
          townshipChiefsCount += 1;
          trackParty(dist.party || "無黨籍");

          nodes.push({
            id: `local-dhead-${city.slug}-${dist.districtSlug}`,
            parentId: officeNodeId,
            agencyCode: `DHEAD-${city.slug.toUpperCase()}-${dist.districtSlug.toUpperCase()}`,
            agencyName: dist.officeName,
            shortName: `${dist.districtName}${dist.chiefTitle}`,
            title: dist.chiefTitle,
            leaderName: dist.chiefName,
            party: dist.party || "無黨籍",
            level: 6,
            rankTier: chiefRankTier,
            termLabel,
            education:
              dist.education.length > 0
                ? dist.education
                : [`詳見內政部地方公職人員資訊專區`],
            experience:
              dist.experience.length > 0
                ? dist.experience
                : [`現任${dist.officeName}${dist.chiefTitle}`],
            photoUrl,
            officialSourceUrl: dist.officialSourceUrl || dist.officeUrl || city.govUrl,
            category: "地方局處",
            dataSource: "moi.gov.tw",
            note: dist.note,
          });
        }
      }
    }

    // =========================================================================
    // 軌二：縣市議會（議長 + 副議長 + 依政黨分組之全體議員）
    // =========================================================================
    const councilNodeId = `local-council-${city.slug}`;
    const speakerDetail = speaker
      ? detailsByKey.get(speaker.parentIdKey)
      : undefined;
    const speakerAvatar = speaker
      ? (avatarByKey.get(speaker.parentIdKey) ?? "")
      : "";
    const speakerParty = speaker?.party ?? "無黨籍";

    if (speaker) {
      speakersCount += 1;
      trackParty(speakerParty);
    }

    nodes.push({
      id: councilNodeId,
      parentId: cityNodeId,
      agencyCode: `COUNCIL-${city.slug.toUpperCase()}`,
      agencyName: city.councilName,
      shortName: city.councilName,
      title: `議長（全會 ${totalSeats} 席）`,
      leaderName: speaker?.name ?? `${city.councilName}議長`,
      party: speakerParty,
      level: 3,
      rankTier: "地方議會議長",
      termLabel,
      education:
        speakerDetail && speakerDetail.education.length > 0
          ? speakerDetail.education
          : ["詳見內政部地方公職人員資訊專區"],
      experience:
        speakerDetail && speakerDetail.experience.length > 0
          ? speakerDetail.experience
          : [`現任${city.councilName}議長`],
      photoUrl: speakerAvatar,
      officialSourceUrl: speaker?.detailUrl || city.councilUrl,
      category: "地方議會",
      dataSource: "moi.gov.tw",
      note: [
        speakerDetail?.address ? `地址：${speakerDetail.address}` : "",
        speakerDetail?.phone ? `電話：${speakerDetail.phone}` : "",
      ]
        .filter(Boolean)
        .join("｜"),
    });

    // 副議長
    if (deputySpeaker) {
      deputySpeakersCount += 1;
      trackParty(deputySpeaker.party);
      const dsDetail = detailsByKey.get(deputySpeaker.parentIdKey);
      const dsAvatar = avatarByKey.get(deputySpeaker.parentIdKey) ?? "";

      nodes.push({
        id: `local-deputy-speaker-${city.slug}`,
        parentId: councilNodeId,
        agencyCode: `DEPUTY-SPK-${city.slug.toUpperCase()}`,
        agencyName: city.councilName,
        shortName: `${city.name}副議長`,
        title: "副議長",
        leaderName: deputySpeaker.name,
        party: deputySpeaker.party,
        level: 4,
        rankTier: "地方議會副議長",
        termLabel,
        education:
          dsDetail && dsDetail.education.length > 0
            ? dsDetail.education
            : ["詳見內政部地方公職人員資訊專區"],
        experience:
          dsDetail && dsDetail.experience.length > 0
            ? dsDetail.experience
            : [`現任${city.councilName}副議長`],
        photoUrl: dsAvatar,
        officialSourceUrl: deputySpeaker.detailUrl || city.councilUrl,
        category: "地方議會",
        dataSource: "moi.gov.tw",
      });
    }

    // 依政黨將該縣市所有議員分組（讓每個縣市議會按政黨整齊展開，且自動套用 party-registry 配色與正式黨徽）
    const byParty = new Map<string, RawMoiOfficial[]>();
    for (const m of members) {
      const list = byParty.get(m.party) ?? [];
      list.push(m);
      byParty.set(m.party, list);
    }

    const sortedParties = Array.from(byParty.entries()).sort(
      (a, b) => b[1].length - a[1].length,
    );

    for (const [partyName, partyMembers] of sortedParties) {
      const partySpec = getPartyStyle(partyName);
      const partySlug = makePartySlug(partyName);
      const caucusNodeId = `local-caucus-${city.slug}-${partySlug}`;
      localCaucusGroupsCount += 1;

      nodes.push({
        id: caucusNodeId,
        parentId: councilNodeId,
        agencyCode: `CAUCUS-${city.slug.toUpperCase()}-${partySlug.toUpperCase()}`,
        agencyName: `${city.councilName}・${partySpec.canonicalName}`,
        shortName: `${partySpec.shortName}（${partyMembers.length}席）`,
        title: `議會政黨分組（${partyMembers.length} 席）`,
        leaderName: `${partySpec.shortName} ${partyMembers.length} 席`,
        party: partySpec.canonicalName,
        level: 4,
        rankTier: "地方議會黨團分組",
        termLabel,
        education: [
          `${city.councilName}${partySpec.canonicalName}席次分組（不含正副議長另列）`,
        ],
        experience: [
          `點擊展開檢視本黨於${city.councilName}全體 ${partyMembers.length} 位現任議員名單、學經歷與官方大頭照`,
        ],
        // 僅使用已存在之正式公開黨徽（國民黨／民進黨／民眾黨），其餘政黨與無黨籍維持高對比核心字徽章
        photoUrl: partySpec.emblemUrl,
        officialSourceUrl: city.councilUrl,
        category: "地方議會",
        dataSource: "moi.gov.tw",
      });

      // Level 5：個別縣市議員
      partyMembers
        .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"))
        .forEach((m, idx) => {
          councilorsCount += 1;
          trackParty(m.party);
          const detail = detailsByKey.get(m.parentIdKey);
          const avatar = avatarByKey.get(m.parentIdKey) ?? "";

          nodes.push({
            id: `local-councilor-${city.slug}-${partySlug}-${String(idx + 1).padStart(3, "0")}`,
            parentId: caucusNodeId,
            agencyCode: m.parentIdKey,
            agencyName: city.councilName,
            shortName: `${city.name}議員`,
            title: city.tier === "直轄市" ? "直轄市議員" : "縣市議員",
            leaderName: m.name,
            party: m.party,
            level: 5,
            rankTier: "地方議員",
            termLabel: detail?.electionLabel || termLabel,
            constituency: city.name,
            education:
              detail && detail.education.length > 0
                ? detail.education
                : ["詳見內政部地方公職人員資訊專區"],
            experience:
              detail && detail.experience.length > 0
                ? detail.experience
                : [`現任${city.councilName}議員`],
            photoUrl: avatar,
            officialSourceUrl: m.detailUrl || city.councilUrl,
            category: "地方議員",
            dataSource: "moi.gov.tw",
            note: [
              detail?.address ? `服務處／地址：${detail.address}` : "",
              detail?.phone ? `電話：${detail.phone}` : "",
            ]
              .filter(Boolean)
              .join("｜"),
          });
        });
    }
  }

  const withLocalAvatars = nodes.filter((n) =>
    n.photoUrl.startsWith("/avatars/local/"),
  ).length;
  const withTownshipAvatars = nodes.filter((n) =>
    n.photoUrl.startsWith("/avatars/townships/"),
  ).length;

  return {
    nodes,
    stats: {
      totalLocalNodes: nodes.length,
      citiesCount: TW_22_CITIES.length,
      mayorsCount,
      speakersCount,
      deputySpeakersCount,
      councilorsCount,
      localExecsCount,
      localBureausCount,
      localBureauHeadsCount,
      localCaucusGroupsCount,
      townshipHubsCount,
      townshipOfficesCount,
      townshipChiefsCount,
      withLocalAvatars,
      withTownshipAvatars,
      partyBreakdown,
    },
  };
}

async function syncLocalNodesToSupabase(nodes: GovOfficialNode[]): Promise<void> {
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

  console.log(
    `[5/5] 同步 ${nodes.length} 筆地方政府與議會資料至 Supabase（upsert 防重複，保留既有中央 297 筆資料）...`,
  );

  const nowIso = new Date().toISOString();

  // 確保每個 gov_code 在 agencies 表皆唯一（避免多個副市長/議員共用同一代碼衝突）
  const usedCodes = new Set<string>();
  const makeUniqueCode = (raw: string | undefined, fallbackId: string) => {
    const base = (raw || `CODE-${fallbackId}`).trim();
    if (!usedCodes.has(base)) {
      usedCodes.add(base);
      return base;
    }
    const unique = `${base}-${fallbackId}`;
    usedCodes.add(unique);
    return unique;
  };

  const agenciesPayload = nodes.map((n, index) => ({
    id: `agency-${n.id}`,
    parent_id: n.parentId ? `agency-${n.parentId}` : null,
    gov_code: makeUniqueCode(n.agencyCode, n.id),
    name: n.agencyName,
    short_name: n.shortName || n.agencyName,
    level: n.level,
    category: n.category,
    official_url: n.officialSourceUrl,
    sort_order: 1000 + index,
    is_active: true,
  }));

  const positionsPayload = nodes.map((n, index) => ({
    id: n.id,
    agency_id: `agency-${n.id}`,
    parent_position_id: n.parentId || null,
    title: n.title,
    rank_tier: n.rankTier || "地方公職",
    level: n.level,
    is_head: !n.title.includes("副") && !n.title.includes("分組"),
    constituency: n.constituency || null,
    committee: n.committee || null,
    sort_order: 1000 + index,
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

  const termsPayload = nodes.map((n) => ({
    id: `term-${n.id}`,
    position_id: n.id,
    person_id: `person-${n.id}`,
    term_label: n.termLabel || "現任",
    is_current: true,
    status: n.title.includes("代理") ? "代理" : "現任",
    official_source_url: n.officialSourceUrl,
    data_source: n.dataSource || "moi.gov.tw",
    synced_at: nowIso,
  }));

  async function upsertBatched(table: string, rows: Record<string, unknown>[]) {
    const batchSize = 150;
    for (let i = 0; i < rows.length; i += batchSize) {
      const slice = rows.slice(i, i + batchSize);
      const { error } = await supabase
        .from(table)
        .upsert(slice, { onConflict: "id" });
      if (error) {
        throw new Error(`Upsert ${table} (offset ${i}) 失敗：${error.message}`);
      }
    }
    console.log(`  ✓ ${table} 已 upsert ${rows.length} 筆地方資料`);
  }

  // 先清除舊版已不再存在的 local-* 暫留列（不動中央 297 筆資料），避免 gov_code 唯一鍵衝突
  const activePositionIds = new Set(nodes.map((n) => n.id));
  const staleLocalRows: Array<{ id: string; level: number }> = [];
  for (let offset = 0; offset < 12000; offset += 1000) {
    const { data: existingRows, error: fetchErr } = await supabase
      .from("positions")
      .select("id,level")
      .like("id", "local-%")
      .order("id", { ascending: true })
      .range(offset, offset + 999);
    if (fetchErr || !existingRows) break;
    for (const row of existingRows as Array<{ id: string; level: number }>) {
      if (!activePositionIds.has(row.id)) {
        staleLocalRows.push(row);
      }
    }
    if (existingRows.length < 1000) break;
  }

  if (staleLocalRows.length > 0) {
    // 依 level 降冪刪除（先刪第 5 層子節點再刪第 4 層父節點，滿足外鍵約束）
    staleLocalRows.sort((a, b) => (b.level ?? 0) - (a.level ?? 0));
    const staleIds = staleLocalRows.map((r) => r.id);
    const batch = 100;
    for (let i = 0; i < staleIds.length; i += batch) {
      const slice = staleIds.slice(i, i + batch);
      await supabase.from("terms").delete().in("id", slice.map((id) => `term-${id}`));
      await supabase.from("positions").delete().in("id", slice);
      await supabase.from("people").delete().in("id", slice.map((id) => `person-${id}`));
      await supabase.from("agencies").delete().in("id", slice.map((id) => `agency-${id}`));
    }
    console.log(
      `  ✓ 已先清除 ${staleIds.length} 筆舊版地方暫留節點`,
    );
  }

  // 依 level 升冪寫入，滿足 agencies.parent_id 與 positions.parent_position_id 外鍵順序
  const sortedAgencies = [...agenciesPayload].sort((a, b) => a.level - b.level);
  const sortedPositions = [...positionsPayload].sort((a, b) => a.level - b.level);

  await upsertBatched("agencies", sortedAgencies);
  await upsertBatched("positions", sortedPositions);
  await upsertBatched("people", peoplePayload);
  await upsertBatched("terms", termsPayload);

  // 查詢全庫最新總筆數（中央 + 地方）
  const { count } = await supabase
    .from("gov_org_chart_nodes")
    .select("*", { count: "exact", head: true });
  console.log(`  🎉 Supabase 同步完成！全站總節點數（中央＋地方 22 縣市）：${count} 筆`);
}

async function main(): Promise<void> {
  loadEnvLocal();
  const forceRefresh = process.argv.includes("--refresh");

  const [officials, bureausByGov] = await Promise.all([
    fetchAllMoiOfficials(),
    fetchDgpaLocalBureaus(),
  ]);

  const { bureauLeaders, execOverrides } = loadBureauHeadsCache();
  const scrapedTownships = loadTownshipsCache();
  const extraAvatarTasks: Array<{ fileKey: string; remoteUrl: string }> = [
    ...execOverrides
      .filter((e) => Boolean(e.remotePhotoUrl))
      .map((e) => ({
        fileKey: `exec-${e.citySlug}-${e.idSuffix}`,
        remoteUrl: e.remotePhotoUrl,
      })),
    ...bureauLeaders
      .filter((l) => Boolean(l.remotePhotoUrl))
      .map((l) => ({
        fileKey: `bhead-${l.citySlug}-${makeStableSlug(`${l.citySlug}-${l.bureauName}-${l.name}`)}`,
        remoteUrl: l.remotePhotoUrl,
      })),
  ];

  const [detailsByKey, avatarByKey, extraAvatarByKey, townshipAvatarByKey] = await Promise.all([
    fetchMoiDetailsWithCache(officials, forceRefresh),
    cacheLocalOfficialAvatars(officials, forceRefresh),
    cacheExtraLocalAvatars(extraAvatarTasks, forceRefresh),
    cacheTownshipAvatars(scrapedTownships, forceRefresh),
  ]);

  const { nodes, stats } = buildLocalNodes(
    officials,
    detailsByKey,
    avatarByKey,
    bureausByGov,
    bureauLeaders,
    execOverrides,
    extraAvatarByKey,
    scrapedTownships,
    townshipAvatarByKey,
  );

  // 確保零孤兒節點（根節點 local-gov-hub 指向中央根節點 president）
  const localIds = new Set(nodes.map((n) => n.id));
  localIds.add("president");
  const orphans = nodes.filter((n) => n.parentId && !localIds.has(n.parentId));
  if (orphans.length > 0) {
    throw new Error(`地方樹發現孤兒節點：${orphans[0].id} -> ${orphans[0].parentId}`);
  }

  const snapshot: LocalSnapshotFile = {
    syncedAt: new Date().toISOString(),
    sources: {
      moiPortal: `${MOI_BASE}/LocalOfficial.aspx`,
      dgpaCsv: DGPA_CSV_URL,
    },
    stats,
    nodes,
  };

  const outPath = path.resolve(
    process.cwd(),
    "src/data/local-gov-snapshot.json",
  );
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), "utf8");

  console.log("\n============================================================");
  console.log("  全台灣 22 縣市政府與議會抓取統計 (Phase 3)");
  console.log("============================================================");
  console.log(`  地方層級總節點數：${stats.totalLocalNodes} 筆`);
  console.log(`    ├─ 縣市總覽與雙軌機關（縣市長 ${stats.mayorsCount}、議長 ${stats.speakersCount}、副議長 ${stats.deputySpeakersCount}）`);
  console.log(`    ├─ 22 縣市高階幕僚（副縣市長／秘書長／副秘書長）：${stats.localExecsCount} 位`);
  console.log(`    ├─ 22 縣市政府一級局處／府內單位（可展開機關名片）：${stats.localBureausCount} 個`);
  console.log(`    ├─ 局處底下掛載之正副首長子節點：${stats.localBureauHeadsCount} 位`);
  console.log(`    ├─ 鄉鎮市區行政分組／公所／現任首長：${stats.townshipHubsCount ?? 0} 組、${stats.townshipOfficesCount ?? 0} 公所、${stats.townshipChiefsCount ?? 0} 位首長`);
  console.log(`    ├─ 22 縣市議會政黨分組節點：${stats.localCaucusGroupsCount} 組`);
  console.log(`    └─ 全體現任縣市議員：${stats.councilorsCount} 席（合計正副議長共 ${stats.councilorsCount + stats.speakersCount + stats.deputySpeakersCount} 席）`);
  console.log(`  已本地快取地方官方大頭照：${stats.withLocalAvatars} 張 (public/avatars/local/) ＋ 鄉鎮市區長 ${stats.withTownshipAvatars ?? 0} 張 (public/avatars/townships/)`);
  console.log("  地方公職人員政黨分布：", JSON.stringify(stats.partyBreakdown));
  console.log("============================================================\n");

  await syncLocalNodesToSupabase(nodes);
}

main().catch((err) => {
  console.error("地方資料抓取腳本執行失敗：", err);
  process.exitCode = 1;
});
