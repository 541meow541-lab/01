/**
 * 自動巡檢與任期異動同步（Phase 4C）
 *
 * 比對「內政部民政司地方公職人員資訊專區（現任名冊）」與 Supabase 目前資料，偵測：
 *   - 縣市長／鄉鎮市區長：卸任換人（replaced）、連任換屆（reelected）、政黨或職稱異動
 *   - 縣市議會議長／副議長／議員：新增（added）、卸任（departed）、連任（reelected）、政黨異動
 * 並可選擇讀入「選舉當選名單」(scripts/data/election-2026-winners.json 或 --feed=URL) 於就職前先行標記。
 *
 * 模式：
 *   --mode=check  （預設）只比對、不寫入任何資料
 *   --mode=apply  寫入 Supabase；就職日前僅寫入「當選待就職」任期列（is_current=false，不影響畫面與既有節點），
 *                 就職日起（MOI 現任名冊已更新）才執行完整同步，並將舊任期封存為「卸任」歷史列。
 *
 * 任期處理原則（terms）：
 *   - 現任：terms.is_current = true，由 gov_org_chart_nodes 視圖顯示
 *   - 當選待就職：term-pending-<positionId>-<yyyymmdd>，is_current=false、start_date=就職日，視圖不顯示
 *   - 卸任歷史：term-hist-<positionId>-<yyyymmdd>，is_current=false、end_date=就職日前一天、status='卸任'
 *   - 絕不刪除既有現任列；位置（positions）與機關（agencies）不新增／刪除孤兒，結構性變動交由完整同步處理
 *
 * 其他選項：
 *   --today=YYYY-MM-DD    覆寫「今天」（測試用，預設為臺北時間今日）
 *   --feed=<path|url>     選舉當選名單來源（亦可用環境變數 ELECTION_FEED）
 *   --skip-sync           apply 時不執行完整同步（只寫入待就職任期）
 *   --min-coverage=0.9    MOI 抓取筆數低於基準筆數此比例時視為來源異常，拒絕 apply
 *   --json                於 stdout 輸出機器可讀摘要
 *
 * 環境變數：NEXT_PUBLIC_SUPABASE_URL、NEXT_PUBLIC_SUPABASE_ANON_KEY（可選 SUPABASE_SERVICE_ROLE_KEY 優先使用）
 */

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizePartyName } from "../src/data/party-registry";

const MOI_BASE = "https://www.moi.gov.tw";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) tw-gov-chart-auto-sync/1.0";
const NEW_TERM_YEARS = "2026–2030";
const DEFAULT_FEED_PATH = path.resolve(
  process.cwd(),
  "scripts",
  "data",
  "election-2026-winners.json",
);
const SNAPSHOT_PATH = path.resolve(
  process.cwd(),
  "src",
  "data",
  "local-gov-snapshot.json",
);
const METRO_CITIES = new Set([
  "臺北市",
  "新北市",
  "桃園市",
  "臺中市",
  "臺南市",
  "高雄市",
]);

type OfficeKind = "mayor" | "township-chief" | "council-member";
type ChangeType =
  | "replaced"
  | "reelected"
  | "added"
  | "departed"
  | "party_change"
  | "title_change"
  | "slot_unresolved";
type Phase = "effective" | "pending";
type Mode = "check" | "apply";

interface CliOptions {
  mode: Mode;
  today: string;
  feed: string;
  skipSync: boolean;
  json: boolean;
  minCoverage: number;
}

interface MoiOfficial {
  kind: OfficeKind;
  cityName: string;
  agency: string;
  title: string;
  name: string;
  party: string;
  detailUrl: string;
  parentIdKey: string;
  effectiveDate: string;
  phase: Phase;
}

interface Slot {
  id: string;
  kind: OfficeKind;
  cityName: string;
  agencyName: string;
  title: string;
  name: string;
  party: string;
  sourceUrl: string;
  termLabel: string;
}

interface Change {
  type: ChangeType;
  kind: OfficeKind;
  cityName: string;
  label: string;
  positionId?: string;
  oldName?: string;
  newName?: string;
  oldParty?: string;
  newParty?: string;
  oldTitle?: string;
  newTitle?: string;
  effectiveDate: string;
  phase: Phase;
  sourceUrl: string;
  origin: "moi" | "feed";
}

interface FeedEntry {
  kind: OfficeKind;
  cityName: string;
  agencyName?: string;
  name: string;
  party?: string;
  title?: string;
  sourceUrl?: string;
  effectiveDate?: string;
}

interface SupabaseCtx {
  client: SupabaseClient;
  url: string;
  key: string;
  keySource: string;
}

// ---------------------------------------------------------------------------
// 共用工具
// ---------------------------------------------------------------------------

function taipeiToday(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function compactDate(isoDate: string): string {
  return isoDate.replaceAll("-", "");
}

function normText(s: string): string {
  return s.replaceAll("台", "臺").replace(/[\s\u3000]+/g, "").trim();
}

function normAgencyKey(s: string): string {
  return normText(s).replace(/區區公所$/, "區公所");
}

function normParty(raw: string): string {
  const s = (raw || "").trim();
  if (!s || s === "無") return "無黨籍";
  return normalizePartyName(s);
}

function normTitle(raw: string): string {
  return normText(raw).replace(/（.*?）|\(.*?\)/g, "");
}

function decodeEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) =>
      String.fromCodePoint(parseInt(h, 16)),
    )
    .replace(/&#(\d+);/g, (_, d: string) =>
      String.fromCodePoint(parseInt(d, 10)),
    )
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function readNonEmptyEnv(name: string): string {
  const raw = process.env[name];
  if (!raw) return "";
  return raw.trim().replace(/^["']|["']$/g, "").trim();
}

function firstNonEmptyEnv(
  ...names: string[]
): { name: string; value: string } | null {
  for (const name of names) {
    const value = readNonEmptyEnv(name);
    if (value) return { name, value };
  }
  return null;
}

function formatSupabaseEnvDiagnostics(): string {
  const names = [
    "NEXT_PUBLIC_SUPABASE_URL",
    "SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_ANON_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ];
  return names
    .map((n) => `${n}=${readNonEmptyEnv(n) ? "已設定" : "未設定"}`)
    .join("、");
}

function loadEnvLocal(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!readNonEmptyEnv(key)) process.env[key] = val;
  }
}

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    mode: "check",
    today: taipeiToday(),
    feed: readNonEmptyEnv("ELECTION_FEED"),
    skipSync: false,
    json: false,
    minCoverage: 0.9,
  };
  for (const arg of argv) {
    if (arg.startsWith("--mode=")) {
      const v = arg.slice(7);
      if (v !== "check" && v !== "apply") {
        throw new Error(`--mode 只接受 check 或 apply，收到：${v}`);
      }
      opts.mode = v;
    } else if (arg.startsWith("--today=")) {
      opts.today = arg.slice(8);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(opts.today)) {
        throw new Error(`--today 格式需為 YYYY-MM-DD：${opts.today}`);
      }
    } else if (arg.startsWith("--feed=")) {
      opts.feed = arg.slice(7);
    } else if (arg === "--skip-sync") {
      opts.skipSync = true;
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg.startsWith("--min-coverage=")) {
      opts.minCoverage = Number(arg.slice(15));
    }
  }
  if (!opts.feed && fs.existsSync(DEFAULT_FEED_PATH)) {
    opts.feed = DEFAULT_FEED_PATH;
  }
  return opts;
}

function nextTermLabel(cityName: string): string {
  return METRO_CITIES.has(cityName)
    ? `第5屆（${NEW_TERM_YEARS}）`
    : `第21屆（${NEW_TERM_YEARS}）`;
}

function termStartYear(termLabel: string): number {
  const m = termLabel.match(/（(\d{4})[–-]/);
  return m ? Number(m[1]) : 0;
}

/**
 * 由 MOI 公職人員編號推算任期生效日：
 *   MYR + 民國年(3) + 月(2)，例如 MYR11112… = 民國 111 年 12 月（12/25 就職）
 * 官派區長（DMR…）等非選舉編號視為已生效（今日）。
 */
function deriveEffective(
  parentIdKey: string,
  today: string,
): { effectiveDate: string; phase: Phase } {
  const m = parentIdKey.match(/^MYR(\d{3})(\d{2})/);
  if (!m) return { effectiveDate: today, phase: "effective" };
  const year = Number(m[1]) + 1911;
  const month = m[2];
  const date = month === "12" ? `${year}-12-25` : `${year}-${month}-01`;
  return { effectiveDate: date, phase: date > today ? "pending" : "effective" };
}

// ---------------------------------------------------------------------------
// MOI 現任名冊
// ---------------------------------------------------------------------------

const MOI_SOURCES: Array<{
  typ: string;
  n: number;
  pageSize: number;
  kind: OfficeKind;
}> = [
  { typ: "KND0004", n: 578, pageSize: 100, kind: "mayor" },
  { typ: "KND0005", n: 579, pageSize: 100, kind: "mayor" },
  { typ: "KND0001", n: 573, pageSize: 1000, kind: "council-member" },
  { typ: "KND0002", n: 574, pageSize: 1000, kind: "council-member" },
  { typ: "KND0006", n: 580, pageSize: 300, kind: "township-chief" },
  { typ: "KND0009", n: 581, pageSize: 100, kind: "township-chief" },
  { typ: "KND0010", n: 582, pageSize: 300, kind: "township-chief" },
];

async function fetchTextWithRetry(url: string, attempts = 3): Promise<string> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(30000),
      });
      if (res.ok) return await res.text();
      lastError = new Error(`HTTP ${res.status}`);
    } catch (err) {
      lastError = err;
    }
    await new Promise((r) => setTimeout(r, 800 * (i + 1)));
  }
  throw new Error(
    `抓取失敗 ${url}：${lastError instanceof Error ? lastError.message : String(lastError)}`,
  );
}

function parseMoiList(
  html: string,
  kind: OfficeKind,
  today: string,
): MoiOfficial[] {
  const results: MoiOfficial[] = [];
  for (const block of html.split('<div class="block">').slice(1)) {
    const name = decodeEntities(
      block.match(/<div class="caption">\s*<span>([^<]*)<\/span>/i)?.[1] ?? "",
    ).replace(/\s+/g, "");
    const locate = normText(
      decodeEntities(
        block.match(/<div class="locate">\s*<span>([^<]*)<\/span>/i)?.[1] ?? "",
      ),
    );
    const party = decodeEntities(
      block.match(/<div class="group">\s*<span>([^<]*)<\/span>/i)?.[1] ?? "無",
    );
    const link = decodeEntities(
      block.match(/<a[^>]+href="([^"]*LocalOfficial_Content\.aspx[^"]*)"/i)?.[1] ?? "",
    );
    const posBlock = block.match(/<div class="position">([\s\S]*?)<\/div>/i)?.[1] ?? "";
    const spans = [...posBlock.matchAll(/<span>([^<]*)<\/span>/gi)].map((m) =>
      normText(decodeEntities(m[1])),
    );
    if (!name || !locate) continue;

    const detailUrl = link
      ? link.startsWith("http")
        ? link
        : `${MOI_BASE}${link.startsWith("/") ? "" : "/"}${link}`
      : `${MOI_BASE}/LocalOfficial.aspx`;
    const parentIdKey =
      detailUrl.match(/_PARENT_ID=([A-Za-z0-9_-]+)/i)?.[1] ??
      `${kind}-${locate}-${name}`;
    const eff = deriveEffective(parentIdKey, today);

    results.push({
      kind,
      cityName: locate,
      agency: spans[0] ?? "",
      title: spans[1] ?? "",
      name,
      party: normParty(party),
      detailUrl,
      parentIdKey,
      effectiveDate: eff.effectiveDate,
      phase: eff.phase,
    });
  }
  return results;
}

async function fetchMoiOfficials(today: string): Promise<MoiOfficial[]> {
  const all: MoiOfficial[] = [];
  for (const src of MOI_SOURCES) {
    const url = `${MOI_BASE}/LocalOfficial.aspx?n=${src.n}&TYP=${src.typ}&PageSize=${src.pageSize}`;
    const html = await fetchTextWithRetry(url);
    const rows = parseMoiList(html, src.kind, today);
    console.log(`  · MOI ${src.typ}（${src.kind}）：${rows.length} 筆`);
    all.push(...rows);
  }
  return all;
}

// ---------------------------------------------------------------------------
// 基準資料（Supabase 視圖；無連線時退回本地快照）
// ---------------------------------------------------------------------------

interface BaselineRow {
  id: string;
  agencyName: string;
  category: string;
  title: string;
  leaderName: string;
  party: string;
  termLabel: string;
  sourceUrl: string;
}

interface ViewRow {
  id: string;
  agency_name: string | null;
  category: string | null;
  title: string | null;
  leader_name: string | null;
  party: string | null;
  term_label: string | null;
  official_source_url: string | null;
}

function createSupabaseCtx(): SupabaseCtx | null {
  // 注意：GitHub Actions 未設定的選用 secret（例如 SUPABASE_SERVICE_ROLE_KEY）會以空字串 "" 傳入，
  // 因此必須忽略空字串／純空白，不可用 `??` 直接串接環境變數。
  const urlEntry = firstNonEmptyEnv("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL");
  const keyEntry = firstNonEmptyEnv(
    "SUPABASE_SERVICE_ROLE_KEY",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "SUPABASE_ANON_KEY",
  );
  if (!urlEntry || !keyEntry) return null;
  const url = urlEntry.value.replace(/\/rest\/v1\/?$/i, "").replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(url)) {
    console.warn(
      `⚠ ${urlEntry.name} 格式無效（需以 http:// 或 https:// 開頭），將視為未設定 Supabase 連線。`,
    );
    return null;
  }
  return {
    client: createClient(url, keyEntry.value, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
    url,
    key: keyEntry.value,
    keySource: keyEntry.name,
  };
}

async function loadBaseline(
  ctx: SupabaseCtx | null,
): Promise<{ rows: BaselineRow[]; source: "supabase" | "snapshot" }> {
  if (ctx) {
    const rows: BaselineRow[] = [];
    for (let offset = 0; offset < 12000; offset += 1000) {
      const { data, error } = await ctx.client
        .from("gov_org_chart_nodes")
        .select(
          "id,agency_name,category,title,leader_name,party,term_label,official_source_url",
        )
        .like("id", "local-%")
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (error || !data) {
        throw new Error(`讀取 Supabase 視圖失敗：${error?.message ?? "無資料"}`);
      }
      for (const r of data as ViewRow[]) {
        rows.push({
          id: r.id,
          agencyName: r.agency_name ?? "",
          category: r.category ?? "",
          title: r.title ?? "",
          leaderName: r.leader_name ?? "",
          party: r.party ?? "無黨籍",
          termLabel: r.term_label ?? "",
          sourceUrl: r.official_source_url ?? "",
        });
      }
      if (data.length < 1000) break;
    }
    return { rows, source: "supabase" };
  }

  const snap = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8")) as {
    nodes: Array<{
      id: string;
      agencyName: string;
      category: string;
      title: string;
      leaderName: string;
      party: string;
      termLabel?: string;
      officialSourceUrl?: string;
    }>;
  };
  return {
    rows: snap.nodes.map((n) => ({
      id: n.id,
      agencyName: n.agencyName,
      category: n.category,
      title: n.title,
      leaderName: n.leaderName,
      party: n.party,
      termLabel: n.termLabel ?? "",
      sourceUrl: n.officialSourceUrl ?? "",
    })),
    source: "snapshot",
  };
}

interface BaselineIndex {
  mayors: Map<string, Slot>;
  chiefs: Map<string, Slot>;
  council: Map<string, Slot[]>;
}

function toSlot(row: BaselineRow, kind: OfficeKind, cityName: string): Slot {
  return {
    id: row.id,
    kind,
    cityName,
    agencyName: normText(row.agencyName),
    title: row.title,
    name: row.leaderName.replace(/\s+/g, ""),
    party: normParty(row.party),
    sourceUrl: row.sourceUrl,
    termLabel: row.termLabel,
  };
}

function indexBaseline(rows: BaselineRow[]): BaselineIndex {
  const mayors = new Map<string, Slot>();
  const chiefs = new Map<string, Slot>();
  const council = new Map<string, Slot[]>();

  for (const row of rows) {
    if (row.id.startsWith("local-gov-") && row.id !== "local-gov-hub") {
      const city = normText(row.agencyName.replace(/政府$/, ""));
      mayors.set(city, toSlot(row, "mayor", city));
    } else if (row.id.startsWith("local-dhead-")) {
      const agency = normAgencyKey(row.agencyName);
      const city = agency.match(/^(.+?[縣市])/)?.[1] ?? "";
      chiefs.set(agency, { ...toSlot(row, "township-chief", city), agencyName: agency });
    } else if (
      row.id.startsWith("local-councilor-") ||
      (row.category === "地方議會" &&
        /議長/.test(row.title) &&
        !row.id.startsWith("local-caucus-"))
    ) {
      const city = normText(row.agencyName.replace(/議會$/, ""));
      const list = council.get(city) ?? [];
      list.push(toSlot(row, "council-member", city));
      council.set(city, list);
    }
  }
  return { mayors, chiefs, council };
}

// ---------------------------------------------------------------------------
// 比對
// ---------------------------------------------------------------------------

function makeChange(
  type: ChangeType,
  slot: Slot | undefined,
  moi: MoiOfficial,
  label: string,
): Change {
  return {
    type,
    kind: moi.kind,
    cityName: moi.cityName,
    label,
    positionId: slot?.id,
    oldName: slot?.name,
    newName: moi.name,
    oldParty: slot?.party,
    newParty: moi.party,
    oldTitle: slot?.title,
    newTitle: moi.title,
    effectiveDate: moi.effectiveDate,
    phase: moi.phase,
    sourceUrl: moi.detailUrl,
    origin: "moi",
  };
}

function isNewCycle(slot: Slot, moi: MoiOfficial): boolean {
  const baseStart = termStartYear(slot.termLabel);
  const newStart = Number(moi.effectiveDate.slice(0, 4));
  // 地方公職每 4 年一屆（如 2022–2026）；MOI 常於就任隔年（2023）或補選年建檔，故需 >= baseStart + 4 才視為跨屆連任
  return baseStart > 0 && newStart >= baseStart + 4 && /^MYR/.test(moi.parentIdKey);
}

function diffSingleSlots(
  baseline: Map<string, Slot>,
  moiMap: Map<string, MoiOfficial>,
): { changes: Change[]; missingSlots: number } {
  const changes: Change[] = [];
  let missingSlots = 0;

  for (const [key, slot] of baseline) {
    const moi = moiMap.get(key);
    if (!moi) {
      missingSlots += 1;
      continue;
    }
    if (moi.name !== slot.name) {
      changes.push(makeChange("replaced", slot, moi, key));
      continue;
    }
    if (isNewCycle(slot, moi)) {
      changes.push(makeChange("reelected", slot, moi, key));
    }
    if (moi.party !== slot.party) {
      changes.push(makeChange("party_change", slot, moi, key));
    }
    if (moi.title && normTitle(moi.title) !== normTitle(slot.title)) {
      changes.push(makeChange("title_change", slot, moi, key));
    }
  }

  for (const [key, moi] of moiMap) {
    if (!baseline.has(key)) {
      changes.push(makeChange("added", undefined, moi, key));
    }
  }
  return { changes, missingSlots };
}

function diffCouncil(
  baseline: Map<string, Slot[]>,
  moiList: MoiOfficial[],
): Change[] {
  const changes: Change[] = [];
  const moiByCity = new Map<string, MoiOfficial[]>();
  for (const m of moiList) {
    const list = moiByCity.get(m.cityName) ?? [];
    list.push(m);
    moiByCity.set(m.cityName, list);
  }

  const cities = new Set<string>([...baseline.keys(), ...moiByCity.keys()]);
  for (const city of cities) {
    const slots = baseline.get(city) ?? [];
    const officials = moiByCity.get(city) ?? [];
    const slotByName = new Map(slots.map((s) => [s.name, s]));
    const moiByName = new Map(officials.map((o) => [o.name, o]));

    for (const [name, slot] of slotByName) {
      const moi = moiByName.get(name);
      if (!moi) {
        changes.push({
          type: "departed",
          kind: "council-member",
          cityName: city,
          label: `${city}議會`,
          positionId: slot.id,
          oldName: slot.name,
          oldParty: slot.party,
          oldTitle: slot.title,
          effectiveDate: taipeiToday(),
          phase: "effective",
          sourceUrl: "",
          origin: "moi",
        });
        continue;
      }
      if (isNewCycle(slot, moi)) {
        changes.push(makeChange("reelected", slot, moi, `${city}議會`));
      }
      if (moi.party !== slot.party) {
        changes.push(makeChange("party_change", slot, moi, `${city}議會`));
      }
    }
    for (const [name, moi] of moiByName) {
      if (!slotByName.has(name)) {
        changes.push(makeChange("added", undefined, moi, `${city}議會`));
      }
    }
  }
  return changes;
}

// ---------------------------------------------------------------------------
// 選舉當選名單（選用）
// ---------------------------------------------------------------------------

async function loadFeed(source: string): Promise<FeedEntry[]> {
  if (!source) return [];
  let text = "";
  if (/^https?:\/\//i.test(source)) {
    text = await fetchTextWithRetry(source);
  } else if (fs.existsSync(source)) {
    text = fs.readFileSync(source, "utf8");
  } else {
    console.log(`  ⚠ 找不到選舉名單來源：${source}（略過）`);
    return [];
  }
  const parsed = JSON.parse(text) as unknown;
  const arr = Array.isArray(parsed)
    ? parsed
    : ((parsed as { entries?: unknown }).entries ?? []);
  if (!Array.isArray(arr)) return [];
  return (arr as FeedEntry[]).filter(
    (e) =>
      e &&
      typeof e.name === "string" &&
      typeof e.cityName === "string" &&
      (e.kind === "mayor" ||
        e.kind === "township-chief" ||
        e.kind === "council-member"),
  );
}

function feedToChanges(
  entries: FeedEntry[],
  idx: BaselineIndex,
  today: string,
): Change[] {
  const changes: Change[] = [];
  for (const e of entries) {
    const effectiveDate = e.effectiveDate ?? "2026-12-25";
    const phase: Phase = effectiveDate > today ? "pending" : "effective";
    const city = normText(e.cityName);
    const name = e.name.replace(/\s+/g, "");
    const party = normParty(e.party ?? "無");
    const base = {
      kind: e.kind,
      cityName: city,
      newName: name,
      newParty: party,
      newTitle: e.title,
      effectiveDate,
      phase,
      sourceUrl: e.sourceUrl ?? "",
      origin: "feed" as const,
    };

    if (e.kind === "council-member") {
      const slots = idx.council.get(city) ?? [];
      const hit = slots.find((s) => s.name === name);
      changes.push({
        ...base,
        type: hit ? "reelected" : "added",
        label: `${city}議會`,
        positionId: hit?.id,
        oldName: hit?.name,
        oldParty: hit?.party,
      });
      continue;
    }

    const key = e.kind === "mayor" ? city : normText(e.agencyName ?? "");
    const slot = (e.kind === "mayor" ? idx.mayors : idx.chiefs).get(key);
    if (!slot) {
      changes.push({ ...base, type: "added", label: key || city });
      continue;
    }
    changes.push({
      ...base,
      type: slot.name === name ? "reelected" : "replaced",
      label: key,
      positionId: slot.id,
      oldName: slot.name,
      oldParty: slot.party,
      oldTitle: slot.title,
    });
  }
  return changes;
}

// ---------------------------------------------------------------------------
// 寫入（apply）
// ---------------------------------------------------------------------------

async function writePendingTerms(
  ctx: SupabaseCtx,
  changes: Change[],
): Promise<number> {
  const rows = changes.filter(
    (c) =>
      c.phase === "pending" &&
      c.positionId &&
      c.newName &&
      (c.type === "replaced" || c.type === "reelected"),
  );
  if (rows.length === 0) return 0;

  const nowIso = new Date().toISOString();
  const people: Array<Record<string, unknown>> = [];
  const terms: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();

  for (const c of rows) {
    const ymd = compactDate(c.effectiveDate);
    const personId = `person-pending-${c.positionId}-${ymd}`;
    if (seen.has(personId)) continue;
    seen.add(personId);
    const reelected = c.type === "reelected";
    people.push({
      id: personId,
      name: c.newName,
      party: c.newParty ?? "無黨籍",
      photo_url: "",
      education: [],
      experience: [
        `2026 九合一選舉${reelected ? "連任" : "當選"}，預定 ${c.effectiveDate} 就職`,
      ],
      bio_note: `當選待就職（前任：${c.oldName ?? "—"}）`,
    });
    terms.push({
      id: `term-pending-${c.positionId}-${ymd}`,
      position_id: c.positionId,
      person_id: personId,
      term_label: nextTermLabel(c.cityName),
      start_date: c.effectiveDate,
      end_date: null,
      is_current: false,
      status: reelected ? "當選待就職（連任）" : "當選待就職",
      official_source_url: c.sourceUrl,
      data_source: c.origin === "feed" ? "election-feed" : "moi.gov.tw",
      synced_at: nowIso,
    });
  }

  const p = await ctx.client.from("people").upsert(people, { onConflict: "id" });
  if (p.error) throw new Error(`寫入待就職 people 失敗：${p.error.message}`);
  const t = await ctx.client.from("terms").upsert(terms, { onConflict: "id" });
  if (t.error) throw new Error(`寫入待就職 terms 失敗：${t.error.message}`);
  return terms.length;
}

interface HistoryCapture {
  positionId: string;
  effectiveDate: string;
  oldLeader: string;
  oldTermLabel: string;
  person: Record<string, unknown> | null;
  term: Record<string, unknown> | null;
}

async function captureHistory(
  ctx: SupabaseCtx,
  changes: Change[],
  baselineRows: BaselineRow[],
): Promise<HistoryCapture[]> {
  const byId = new Map(baselineRows.map((r) => [r.id, r]));
  const targets = new Map<string, Change>();
  for (const c of changes) {
    if (
      c.phase === "effective" &&
      c.positionId &&
      c.kind !== "council-member" &&
      (c.type === "replaced" || c.type === "reelected")
    ) {
      targets.set(c.positionId, c);
    }
  }

  const captures: HistoryCapture[] = [];
  for (const [positionId, c] of targets) {
    const base = byId.get(positionId);
    const [person, term] = await Promise.all([
      ctx.client.from("people").select("*").eq("id", `person-${positionId}`).maybeSingle(),
      ctx.client.from("terms").select("*").eq("id", `term-${positionId}`).maybeSingle(),
    ]);
    captures.push({
      positionId,
      effectiveDate: c.effectiveDate,
      oldLeader: base?.leaderName ?? c.oldName ?? "",
      oldTermLabel: base?.termLabel ?? "",
      person: (person.data as Record<string, unknown> | null) ?? null,
      term: (term.data as Record<string, unknown> | null) ?? null,
    });
  }
  return captures;
}

interface SnapshotNode {
  id: string;
  leaderName: string;
  termLabel?: string;
  title: string;
  officialSourceUrl?: string;
}

async function finalizeHandover(
  ctx: SupabaseCtx,
  captures: HistoryCapture[],
): Promise<{ archived: number; unchanged: number }> {
  const snap = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, "utf8")) as {
    nodes: SnapshotNode[];
  };
  const newById = new Map(snap.nodes.map((n) => [n.id, n]));
  const nowIso = new Date().toISOString();
  let archived = 0;
  let unchanged = 0;

  for (const cap of captures) {
    const node = newById.get(cap.positionId);
    const leaderChanged = node ? node.leaderName.replace(/\s+/g, "") !== cap.oldLeader.replace(/\s+/g, "") : false;
    const labelChanged = node ? (node.termLabel ?? "") !== cap.oldTermLabel : false;
    if (!node || (!leaderChanged && !labelChanged)) {
      unchanged += 1;
      continue;
    }

    const ymd = compactDate(cap.effectiveDate);
    const histPersonId = `person-hist-${cap.positionId}-${ymd}`;

    if (cap.person && cap.term) {
      const personRow = {
        ...cap.person,
        id: histPersonId,
      } as Record<string, unknown>;
      delete personRow.created_at;
      delete personRow.updated_at;
      const p = await ctx.client.from("people").upsert(personRow, { onConflict: "id" });
      if (p.error) throw new Error(`寫入卸任 people 失敗：${p.error.message}`);

      const t = await ctx.client.from("terms").upsert(
        {
          id: `term-hist-${cap.positionId}-${ymd}`,
          position_id: cap.positionId,
          person_id: histPersonId,
          term_label: (cap.term.term_label as string | null) ?? cap.oldTermLabel,
          start_date: (cap.term.start_date as string | null) ?? null,
          end_date: addDays(cap.effectiveDate, -1),
          is_current: false,
          status: "卸任",
          official_source_url: (cap.term.official_source_url as string | null) ?? "",
          data_source: (cap.term.data_source as string | null) ?? "moi.gov.tw",
          synced_at: nowIso,
        },
        { onConflict: "id" },
      );
      if (t.error) throw new Error(`寫入卸任 terms 失敗：${t.error.message}`);
      archived += 1;
    }

    // 新任期：補上生效日、清除可能殘留的 end_date，並清理已轉正的待就職列
    const upd = await ctx.client
      .from("terms")
      .update({
        start_date: cap.effectiveDate,
        end_date: null,
        status: node.title.includes("代理") ? "代理" : "現任",
      })
      .eq("id", `term-${cap.positionId}`);
    if (upd.error) throw new Error(`更新新任期失敗：${upd.error.message}`);

    await ctx.client.from("terms").delete().like("id", `term-pending-${cap.positionId}-%`);
    await ctx.client.from("people").delete().like("id", `person-pending-${cap.positionId}-%`);
  }
  return { archived, unchanged };
}

function runFullSync(ctx: SupabaseCtx): boolean {
  console.log("\n▶ 執行完整同步 (scripts/fetch-local-gov.ts)…");
  const result = spawnSync("npx", ["tsx", "scripts/fetch-local-gov.ts"], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: ctx.url,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: ctx.key,
    },
  });
  return result.status === 0;
}

// ---------------------------------------------------------------------------
// 輸出
// ---------------------------------------------------------------------------

const TYPE_LABEL: Record<ChangeType, string> = {
  replaced: "卸任換人",
  reelected: "連任／換屆",
  added: "新增",
  departed: "卸任／不在名冊",
  party_change: "政黨異動",
  title_change: "職稱異動",
  slot_unresolved: "無法對應機關",
};

function describe(c: Change): string {
  const who =
    c.oldName && c.newName && c.oldName !== c.newName
      ? `${c.oldName} → ${c.newName}`
      : (c.newName ?? c.oldName ?? "");
  const extra =
    c.type === "party_change"
      ? `（${c.oldParty} → ${c.newParty}）`
      : c.type === "title_change"
        ? `（${c.oldTitle} → ${c.newTitle}）`
        : "";
  const phase = c.phase === "pending" ? `待就職 ${c.effectiveDate}` : `生效 ${c.effectiveDate}`;
  return `[${TYPE_LABEL[c.type]}] ${c.label}：${who}${extra}｜${phase}｜${c.origin}`;
}

function setGithubOutput(key: string, value: string): void {
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
}

function writeStepSummary(markdown: string): void {
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  loadEnvLocal();
  const opts = parseArgs(process.argv.slice(2));
  const ctx = createSupabaseCtx();

  console.log(
    `🛰  政府人事自動巡檢｜mode=${opts.mode}｜today=${opts.today}｜feed=${opts.feed || "（無）"}｜supabase=${ctx ? `已連線(${ctx.keySource})` : "未設定"}`,
  );
  if (opts.mode === "apply" && !ctx) {
    throw new Error(
      `apply 模式需要 Supabase 連線：請設定 NEXT_PUBLIC_SUPABASE_URL 與 NEXT_PUBLIC_SUPABASE_ANON_KEY（或 SUPABASE_SERVICE_ROLE_KEY）。目前偵測狀態：${formatSupabaseEnvDiagnostics()}`,
    );
  }

  console.log("\n[1/4] 讀取基準資料…");
  const baseline = await loadBaseline(ctx);
  const idx = indexBaseline(baseline.rows);
  const councilCount = [...idx.council.values()].reduce((n, l) => n + l.length, 0);
  console.log(
    `  ✓ 基準來源：${baseline.source}｜縣市長 ${idx.mayors.size}、鄉鎮市區長 ${idx.chiefs.size}、議長/副議長/議員 ${councilCount}`,
  );

  console.log("\n[2/4] 抓取內政部現任名冊…");
  const moiAll = await fetchMoiOfficials(opts.today);

  const dedupeLatest = (list: MoiOfficial[], keyOf: (o: MoiOfficial) => string): Map<string, MoiOfficial> => {
    const map = new Map<string, MoiOfficial>();
    for (const o of list) {
      const k = keyOf(o);
      const prev = map.get(k);
      if (!prev || o.parentIdKey > prev.parentIdKey) map.set(k, o);
    }
    return map;
  };

  const moiMayors = dedupeLatest(
    moiAll.filter((o) => o.kind === "mayor"),
    (o) => o.cityName,
  );

  // 鄉鎮市區長：清單頁偶有未填機關名者，依「同縣市＋同姓名」對應基準機關
  const chiefsByCityName = new Map<string, Slot>();
  for (const slot of idx.chiefs.values()) {
    chiefsByCityName.set(`${slot.cityName}|${slot.name}`, slot);
  }
  const unresolved: MoiOfficial[] = [];
  const chiefOfficials = moiAll
    .filter((o) => o.kind === "township-chief")
    .map((o) => {
      if (o.agency) return { ...o, agency: normAgencyKey(o.agency) };
      const hit = chiefsByCityName.get(`${o.cityName}|${o.name}`);
      if (hit) return { ...o, agency: normAgencyKey(hit.agencyName) };
      unresolved.push(o);
      return o;
    })
    .filter((o) => Boolean(o.agency));
  const moiChiefs = dedupeLatest(chiefOfficials, (o) => o.agency);
  const moiCouncil = moiAll.filter((o) => o.kind === "council-member");

  const coverage = {
    mayor: idx.mayors.size ? moiMayors.size / idx.mayors.size : 1,
    chief: idx.chiefs.size ? moiChiefs.size / idx.chiefs.size : 1,
    council: councilCount ? moiCouncil.length / councilCount : 1,
  };
  const coverageOk =
    coverage.mayor >= opts.minCoverage &&
    coverage.chief >= opts.minCoverage &&
    coverage.council >= opts.minCoverage;
  console.log(
    `  ✓ 覆蓋率：縣市長 ${(coverage.mayor * 100).toFixed(1)}%｜鄉鎮市區長 ${(coverage.chief * 100).toFixed(1)}%｜民代 ${(coverage.council * 100).toFixed(1)}%${coverageOk ? "" : "  ⚠ 低於門檻"}`,
  );

  console.log("\n[3/4] 比對異動…");
  const mayorDiff = diffSingleSlots(idx.mayors, moiMayors);
  const chiefDiff = diffSingleSlots(idx.chiefs, moiChiefs);
  const changes: Change[] = [
    ...mayorDiff.changes,
    ...chiefDiff.changes,
    ...diffCouncil(idx.council, moiCouncil),
    ...unresolved.map(
      (o): Change => ({
        ...makeChange("slot_unresolved", undefined, o, `${o.cityName}（機關未填）`),
      }),
    ),
    ...feedToChanges(await loadFeed(opts.feed), idx, opts.today),
  ];

  const actionable = changes.filter((c) => c.type !== "slot_unresolved");
  const effective = actionable.filter((c) => c.phase === "effective");
  const pending = actionable.filter((c) => c.phase === "pending");
  const moiPending = pending.filter((c) => c.origin === "moi");

  const countBy = (list: Change[]): string => {
    const m = new Map<ChangeType, number>();
    for (const c of list) m.set(c.type, (m.get(c.type) ?? 0) + 1);
    return [...m.entries()].map(([t, n]) => `${TYPE_LABEL[t]} ${n}`).join("、") || "無";
  };
  console.log(`  生效中異動：${effective.length}（${countBy(effective)}）`);
  console.log(`  待就職／未生效：${pending.length}（${countBy(pending)}）`);
  if (unresolved.length > 0) console.log(`  無法對應機關：${unresolved.length}`);
  console.log(
    `  名冊缺漏（基準有、名冊無）：縣市長 ${mayorDiff.missingSlots}、鄉鎮市區長 ${chiefDiff.missingSlots}`,
  );
  for (const c of [...effective, ...pending].slice(0, 60)) console.log(`   - ${describe(c)}`);
  if (effective.length + pending.length > 60) {
    console.log(`   …另有 ${effective.length + pending.length - 60} 筆`);
  }

  let pendingWritten = 0;
  let syncResult: "not-run" | "no-change" | "deferred" | "skipped" | "ok" | "failed" = "not-run";
  let archived = 0;

  if (opts.mode === "apply" && ctx) {
    console.log("\n[4/4] 套用更新…");
    if (!coverageOk) {
      throw new Error("MOI 來源覆蓋率低於門檻，為避免誤刪資料已中止 apply。");
    }

    pendingWritten = await writePendingTerms(ctx, pending);
    console.log(`  ✓ 當選待就職任期列：${pendingWritten} 筆（is_current=false，不影響畫面）`);

    if (effective.length === 0) {
      syncResult = "no-change";
      console.log("  ✓ 無生效中異動，不需完整同步。");
    } else if (moiPending.length > 0) {
      syncResult = "deferred";
      console.log(
        `  ⏸ 名冊含 ${moiPending.length} 筆尚未就職之當選資料；為避免提前公布，完整同步延後至就職日後。`,
      );
    } else if (opts.skipSync) {
      syncResult = "skipped";
      console.log("  ⏭ 依 --skip-sync 略過完整同步。");
    } else {
      const captures = await captureHistory(ctx, effective, baseline.rows);
      if (!runFullSync(ctx)) {
        syncResult = "failed";
        throw new Error("完整同步失敗（fetch-local-gov.ts 非 0 結束）。");
      }
      const result = await finalizeHandover(ctx, captures);
      archived = result.archived;
      syncResult = "ok";
      console.log(
        `  ✓ 完整同步完成；舊任期封存 ${result.archived} 筆（卸任歷史），未變動 ${result.unchanged} 筆。`,
      );
    }
  } else {
    console.log("\n[4/4] check 模式：未寫入任何資料。");
  }

  const summary = {
    mode: opts.mode,
    today: opts.today,
    baselineSource: baseline.source,
    coverage,
    effectiveChanges: effective.length,
    pendingChanges: pending.length,
    unresolved: unresolved.length,
    pendingWritten,
    archived,
    sync: syncResult,
  };

  setGithubOutput("changes_detected", String(effective.length + pending.length > 0));
  setGithubOutput("effective_changes", String(effective.length));
  setGithubOutput("pending_changes", String(pending.length));
  setGithubOutput("sync_result", syncResult);

  const lines = [...effective, ...pending].slice(0, 40).map((c) => `| ${TYPE_LABEL[c.type]} | ${c.label} | ${c.oldName ?? ""} | ${c.newName ?? ""} | ${c.phase === "pending" ? "待就職" : "生效"} ${c.effectiveDate} |`);
  writeStepSummary(
    [
      `### 政府人事自動巡檢（${opts.mode}）`,
      `- 基準：${baseline.source}｜生效中異動 **${effective.length}**｜待就職 **${pending.length}**｜同步：**${syncResult}**`,
      lines.length
        ? `\n| 類型 | 職位 | 舊任 | 新任 | 狀態 |\n| --- | --- | --- | --- | --- |\n${lines.join("\n")}`
        : "\n_無異動_",
    ].join("\n"),
  );

  if (opts.json) console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error("❌ 自動巡檢失敗：", err instanceof Error ? err.message : err);
  process.exit(1);
});
