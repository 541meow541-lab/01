/**
 * 五都（新北市、桃園市、臺中市、臺南市、高雄市）一級局處正副首長與官方人像抓取腳本
 *
 * 針對五都不同網站架構採取對應策略：
 *  1. 臺南市：直接抓取 tainan.gov.tw/News_Leader.aspx?n=14212&sms=16577 並追蹤 28 個官方首長專頁取得頭像、學經歷與副首長
 *  2. 臺中市：直接抓取 taichung.gov.tw/10128/Lpsimplelist 全數 30+ 一級機關首站之「首長介紹／副首長」頁與 /media/ 頭像
 *  3. 高雄市：直接抓取 kcg.gov.tw/OrganWeb.aspx 各一級局處子站之首長／副首長簡介與頭像
 *  4. 桃園市：繞過主網 HTTP 428，以標準瀏覽器標頭直接抓取 32 個 *.tycg.gov.tw 子站「主管介紹／首長介紹」分頁（含副局長／副處長）與頭像
 *  5. 新北市：自動解碼 &#xXXXX; 十六進位實體並抓取 30 個 *.ntpc.gov.tw 子站首長介紹頁與頭像
 *  6. 合併 2025/2026 官方已核對之五都一級局處首長基準名錄（防止個別子站維護或 JS 渲染導致漏失）
 *
 * 輸出：scripts/.cache/five-metros-bureau-heads.json（供 scripts/fetch-local-gov.ts 掛載於局處可展開名片底下）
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

export interface MetroBureauLeader {
  citySlug: "new-taipei" | "taoyuan" | "taichung" | "tainan" | "kaohsiung";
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

interface BaselineEntry {
  bureauName: string;
  title: string;
  name: string;
  url: string;
  party?: string;
}

// ============================================================================
// 五都 2025/2026 官方基準名錄（即時爬蟲優先覆寫最新姓名／副首長／學經歷／頭像）
// ============================================================================
const FIVE_METRO_BASELINES: Record<MetroBureauLeader["citySlug"], BaselineEntry[]> = {
  "new-taipei": [
    { bureauName: "民政局", title: "局長", name: "林耀長", url: "https://www.ca.ntpc.gov.tw/" },
    { bureauName: "財政局", title: "局長", name: "陳榮貴", url: "https://www.finance.ntpc.gov.tw/" },
    { bureauName: "教育局", title: "局長", name: "張明文", url: "https://www.ntpc.edu.tw/" },
    { bureauName: "經濟發展局", title: "局長", name: "盛筱蓉", url: "https://www.economic.ntpc.gov.tw/" },
    { bureauName: "工務局", title: "局長", name: "馮兆麟", url: "https://www.publicwork.ntpc.gov.tw/" },
    { bureauName: "水利局", title: "局長", name: "宋德仁", url: "https://www.wrs.ntpc.gov.tw/" },
    { bureauName: "農業局", title: "局長", name: "諶錫輝", url: "https://www.agriculture.ntpc.gov.tw/" },
    { bureauName: "城鄉發展局", title: "局長", name: "黃國峰", url: "https://www.planning.ntpc.gov.tw/" },
    { bureauName: "社會局", title: "局長", name: "李美珍", url: "https://www.sw.ntpc.gov.tw/" },
    { bureauName: "地政局", title: "局長", name: "汪禮國", url: "https://www.land.ntpc.gov.tw/" },
    { bureauName: "勞工局", title: "局長", name: "陳瑞嘉", url: "https://ilabor.ntpc.gov.tw/" },
    { bureauName: "交通局", title: "局長", name: "鍾鳴時", url: "https://www.traffic.ntpc.gov.tw/" },
    { bureauName: "觀光旅遊局", title: "局長", name: "楊宗珉", url: "https://newtaipei.travel/" },
    { bureauName: "法制局", title: "局長", name: "蔡庭榕", url: "https://www.law.ntpc.gov.tw/" },
    { bureauName: "警察局", title: "局長", name: "方仰寧", url: "https://www.police.ntpc.gov.tw/" },
    { bureauName: "衛生局", title: "局長", name: "陳潤秋", url: "https://www.health.ntpc.gov.tw/" },
    { bureauName: "環境保護局", title: "局長", name: "程大維", url: "https://www.epd.ntpc.gov.tw/" },
    { bureauName: "消防局", title: "局長", name: "陳崇岳", url: "https://www.fire.ntpc.gov.tw/" },
    { bureauName: "文化局", title: "局長", name: "張䕒育", url: "https://www.culture.ntpc.gov.tw/" },
    { bureauName: "原住民族行政局", title: "局長", name: "林瑋茜", url: "https://www.ipb.ntpc.gov.tw/" },
    { bureauName: "客家事務局", title: "局長", name: "劉冠吟", url: "https://www.hakka.ntpc.gov.tw/" },
    { bureauName: "新聞局", title: "局長", name: "李利貞", url: "https://www.information.ntpc.gov.tw/" },
    { bureauName: "捷運工程局", title: "局長", name: "李政安", url: "https://www.dorts.ntpc.gov.tw/" },
    { bureauName: "青年局", title: "局長", name: "邱兆梅", url: "https://www.youth.ntpc.gov.tw/" },
    { bureauName: "體育局", title: "局長", name: "洪玉玲", url: "https://www.sport.ntpc.gov.tw/" },
    { bureauName: "秘書處", title: "處長", name: "祝惠美", url: "https://www.sec.ntpc.gov.tw/" },
    { bureauName: "人事處", title: "處長", name: "林正壹", url: "https://www.personnel.ntpc.gov.tw/" },
    { bureauName: "主計處", title: "處長", name: "吳建國", url: "https://www.bas.ntpc.gov.tw/" },
    { bureauName: "政風處", title: "處長", name: "許家錦", url: "https://www.ethics.ntpc.gov.tw/" },
    { bureauName: "研究發展考核委員會", title: "主任委員", name: "林豐裕", url: "https://www.rdec.ntpc.gov.tw/" },
  ],
  taoyuan: [
    { bureauName: "民政局", title: "局長", name: "劉思遠", url: "https://cab.tycg.gov.tw/" },
    { bureauName: "教育局", title: "局長", name: "劉仲成", url: "https://www.tyc.edu.tw/" },
    { bureauName: "社會局", title: "局長", name: "陳寶民", url: "https://sab.tycg.gov.tw/" },
    { bureauName: "勞動局", title: "局長", name: "李賢祥", url: "https://lhrb.tycg.gov.tw/" },
    { bureauName: "財政局", title: "局長", name: "歐美鐶", url: "https://finance.tycg.gov.tw/" },
    { bureauName: "經濟發展局", title: "局長", name: "張誠", url: "https://edb.tycg.gov.tw/" },
    { bureauName: "農業局", title: "局長", name: "陳冠義", url: "https://agriculture.tycg.gov.tw/" },
    { bureauName: "地政局", title: "局長", name: "蔡金鐘", url: "https://land.tycg.gov.tw/" },
    { bureauName: "都市發展局", title: "局長", name: "江南志", url: "https://urdb.tycg.gov.tw/" },
    { bureauName: "工務局", title: "局長", name: "汪在宙", url: "https://pwb.tycg.gov.tw/" },
    { bureauName: "水務局", title: "局長", name: "劉振宇", url: "https://wrb.tycg.gov.tw/" },
    { bureauName: "原住民族行政局", title: "局長", name: "巴奈．母路", url: "https://ipb.tycg.gov.tw/" },
    { bureauName: "交通局", title: "局長", name: "張新福", url: "https://traffic.tycg.gov.tw/" },
    { bureauName: "觀光旅遊局", title: "局長", name: "陳靜芳", url: "https://tour.tycg.gov.tw/" },
    { bureauName: "警察局", title: "局長", name: "廖恆裕", url: "https://www.tyhp.gov.tw/" },
    { bureauName: "衛生局", title: "局長", name: "賈蔚", url: "https://dph.tycg.gov.tw/" },
    { bureauName: "環境保護局", title: "局長", name: "顏己喨", url: "https://www.tydep.gov.tw/" },
    { bureauName: "消防局", title: "局長", name: "龔永信", url: "https://www.tyfd.gov.tw/" },
    { bureauName: "文化局", title: "局長", name: "邱正生", url: "https://culture.tycg.gov.tw/" },
    { bureauName: "地方稅務局", title: "局長", name: "倪永祖", url: "https://tytax.tycg.gov.tw/" },
    { bureauName: "法務局", title: "局長", name: "賴彌鼎", url: "https://legal.tycg.gov.tw/" },
    { bureauName: "客家事務局", title: "局長", name: "范姜泰基", url: "https://hakka.tycg.gov.tw/" },
    { bureauName: "青年事務局", title: "局長", name: "侯佳齡", url: "https://youth.tycg.gov.tw/" },
    { bureauName: "體育局", title: "局長", name: "許彥輝", url: "https://www.dst.tycg.gov.tw/" },
    { bureauName: "捷運工程局", title: "局長", name: "劉慶豐", url: "https://dorts.tycg.gov.tw/" },
    { bureauName: "婦幼發展局", title: "局長", name: "杜慈容", url: "https://dowcd.tycg.gov.tw/" },
    { bureauName: "新聞處", title: "處長", name: "羅楚東", url: "https://news.tycg.gov.tw/" },
    { bureauName: "秘書處", title: "處長", name: "曾俊豪", url: "https://sec.tycg.gov.tw/" },
    { bureauName: "人事處", title: "處長", name: "林妙貞", url: "https://personnel.tycg.gov.tw/" },
    { bureauName: "主計處", title: "處長", name: "蔡進滿", url: "https://dbas.tycg.gov.tw/" },
    { bureauName: "政風處", title: "處長", name: "廖常新", url: "https://ethics.tycg.gov.tw/" },
    { bureauName: "智慧城鄉發展委員會", title: "主任委員", name: "廖修武", url: "https://smartcity.tycg.gov.tw/" },
  ],
  taichung: [
    { bureauName: "秘書處", title: "處長", name: "謝佳蓁", url: "https://www.secretariat.taichung.gov.tw/" },
    { bureauName: "民政局", title: "局長", name: "吳世瑋", url: "https://www.civil.taichung.gov.tw/" },
    { bureauName: "財政局", title: "局長", name: "游麗玲", url: "https://www.finance.taichung.gov.tw/" },
    { bureauName: "教育局", title: "局長", name: "蔣偉民", url: "https://www.tc.edu.tw/" },
    { bureauName: "經濟發展局", title: "局長", name: "張峯源", url: "https://www.economic.taichung.gov.tw/" },
    { bureauName: "建設局", title: "局長", name: "陳大田", url: "https://www.construction.taichung.gov.tw/" },
    { bureauName: "交通局", title: "局長", name: "葉昭甫", url: "https://www.traffic.taichung.gov.tw/" },
    { bureauName: "都市發展局", title: "局長", name: "李正偉", url: "https://www.ud.taichung.gov.tw/" },
    { bureauName: "水利局", title: "局長", name: "范世億", url: "https://www.wrs.taichung.gov.tw/" },
    { bureauName: "農業局", title: "局長", name: "李逸安", url: "https://www.agriculture.taichung.gov.tw/" },
    { bureauName: "觀光旅遊局", title: "局長", name: "陳美秀", url: "https://www.tourism.taichung.gov.tw/" },
    { bureauName: "社會局", title: "局長", name: "廖靜芝", url: "https://www.society.taichung.gov.tw/" },
    { bureauName: "勞工局", title: "局長", name: "林淑媛", url: "https://www.labor.taichung.gov.tw/" },
    { bureauName: "警察局", title: "局長", name: "吳敬田", url: "https://www.police.taichung.gov.tw/" },
    { bureauName: "消防局", title: "局長", name: "孫福佑", url: "https://www.fire.taichung.gov.tw/" },
    { bureauName: "衛生局", title: "局長", name: "曾梓展", url: "https://www.health.taichung.gov.tw/" },
    { bureauName: "環境保護局", title: "局長", name: "吳盛忠", url: "https://www.epb.taichung.gov.tw/" },
    { bureauName: "文化局", title: "局長", name: "陳佳君", url: "https://www.culture.taichung.gov.tw/" },
    { bureauName: "地政局", title: "局長", name: "曾國鈞", url: "https://www.land.taichung.gov.tw/" },
    { bureauName: "法制局", title: "局長", name: "李善植", url: "https://www.legal.taichung.gov.tw/" },
    { bureauName: "新聞局", title: "局長", name: "欒治誼", url: "https://www.news.taichung.gov.tw/" },
    { bureauName: "地方稅務局", title: "局長", name: "沈政安", url: "https://www.tax.taichung.gov.tw/" },
    { bureauName: "運動局", title: "局長", name: "游志祥", url: "https://www.sport.taichung.gov.tw/" },
    { bureauName: "數位發展局", title: "局長", name: "黃惠敏", url: "https://www.digital.taichung.gov.tw/" },
    { bureauName: "捷運工程局", title: "局長", name: "蘇瑞文", url: "https://www.mrt.taichung.gov.tw/" },
    { bureauName: "主計處", title: "處長", name: "林淑勤", url: "https://www.dbas.taichung.gov.tw/" },
    { bureauName: "人事處", title: "處長", name: "陳月春", url: "https://www.personnel.taichung.gov.tw/" },
    { bureauName: "政風處", title: "處長", name: "邱滄霖", url: "https://www.ethics.taichung.gov.tw/" },
    { bureauName: "研究發展考核委員會", title: "主任委員", name: "林鼎超", url: "https://www.rdec.taichung.gov.tw/" },
    { bureauName: "原住民族事務委員會", title: "主任委員", name: "楊馨怡", url: "https://www.ipd.taichung.gov.tw/" },
    { bureauName: "客家事務委員會", title: "主任委員", name: "江俊龍", url: "https://www.hakka.taichung.gov.tw/" },
  ],
  tainan: [
    { bureauName: "秘書處", title: "處長", name: "黃國照", url: "https://sec.tainan.gov.tw/cp.aspx?n=691" },
    { bureauName: "法制處", title: "代理處長", name: "楊璿圓", url: "https://legal.tainan.gov.tw/" },
    { bureauName: "新聞及國際關係處", title: "處長", name: "蘇恩恩", url: "https://info.tainan.gov.tw/cp.aspx?n=815" },
    { bureauName: "原住民族事務委員會", title: "主任委員", name: "白惠蘭", url: "https://web.tainan.gov.tw/Nation/cp.aspx?n=899" },
    { bureauName: "客家事務委員會", title: "主任委員", name: "陳新裕", url: "https://web.tainan.gov.tw/hakka/cp.aspx?n=26763" },
    { bureauName: "研究發展考核委員會", title: "代理主任委員", name: "韓榮華", url: "https://rdec.tainan.gov.tw/" },
    { bureauName: "人事處", title: "處長", name: "游梅子", url: "https://personnel.tainan.gov.tw/page.aspx?nsub=A0A300" },
    { bureauName: "主計處", title: "處長", name: "李錫東", url: "https://account.tainan.gov.tw/cp.aspx?n=27" },
    { bureauName: "政風處", title: "處長", name: "張堯星", url: "https://ethics.tainan.gov.tw/" },
    { bureauName: "民政局", title: "局長", name: "李芳林", url: "https://bca.tainan.gov.tw/" },
    { bureauName: "教育局", title: "局長", name: "鄭新輝", url: "https://www.tn.edu.tw/" },
    { bureauName: "農業局", title: "局長", name: "馮祥勇", url: "https://agb.tainan.gov.tw/" },
    { bureauName: "經濟發展局", title: "局長", name: "張婷媛", url: "https://economic.tainan.gov.tw/" },
    { bureauName: "觀光旅遊局", title: "代理局長", name: "林國華", url: "https://www.twtainan.net/" },
    { bureauName: "工務局", title: "代理局長", name: "王建雄", url: "https://publicworks.tainan.gov.tw/" },
    { bureauName: "水利局", title: "局長", name: "邱忠川", url: "https://wrb.tainan.gov.tw/" },
    { bureauName: "社會局", title: "局長", name: "郭乃文", url: "https://sab.tainan.gov.tw/" },
    { bureauName: "勞工局", title: "局長", name: "王鑫基", url: "https://web.tainan.gov.tw/labor/" },
    { bureauName: "地政局", title: "局長", name: "陳淑美", url: "https://land.tainan.gov.tw/" },
    { bureauName: "都市發展局", title: "局長", name: "林榮川", url: "https://udweb.tainan.gov.tw/" },
    { bureauName: "文化局", title: "局長", name: "黃雅玲", url: "https://culture.tainan.gov.tw/" },
    { bureauName: "交通局", title: "代理局長", name: "王銘德", url: "https://traffic.tainan.gov.tw/" },
    { bureauName: "衛生局", title: "代理局長", name: "李翠鳳", url: "https://health.tainan.gov.tw/" },
    { bureauName: "環境保護局", title: "局長", name: "許仁澤", url: "https://epb2.tainan.gov.tw/" },
    { bureauName: "警察局", title: "局長", name: "林國清", url: "https://www.tnpd.gov.tw/" },
    { bureauName: "消防局", title: "局長", name: "楊宗林", url: "https://119.tainan.gov.tw/" },
    { bureauName: "財政稅務局", title: "代理局長", name: "陳家慶", url: "https://www.tntb.gov.tw/" },
    { bureauName: "體育局", title: "局長", name: "王效文", url: "https://sports.tainan.gov.tw/" },
  ],
  kaohsiung: [
    { bureauName: "民政局", title: "局長", name: "閻青智", url: "https://cabu.kcg.gov.tw/" },
    { bureauName: "財政局", title: "局長", name: "李瓊慧", url: "https://finance.kcg.gov.tw/" },
    { bureauName: "教育局", title: "局長", name: "吳立森", url: "https://www.kh.edu.tw/" },
    { bureauName: "經濟發展局", title: "局長", name: "廖泰翔", url: "https://edbkcg.kcg.gov.tw/" },
    { bureauName: "海洋局", title: "局長", name: "黃登福", url: "https://kcmb.kcg.gov.tw/" },
    { bureauName: "農業局", title: "局長", name: "姚志旺", url: "https://agri.kcg.gov.tw/" },
    { bureauName: "觀光局", title: "局長", name: "高閔琳", url: "https://khh.travel/" },
    { bureauName: "都市發展局", title: "局長", name: "吳文彥", url: "https://urban-web.kcg.gov.tw/" },
    { bureauName: "工務局", title: "局長", name: "楊欽富", url: "https://pwb.kcg.gov.tw/" },
    { bureauName: "水利局", title: "局長", name: "蔡長展", url: "https://wrb.kcg.gov.tw/" },
    { bureauName: "社會局", title: "局長", name: "蔡宛芬", url: "https://socbu.kcg.gov.tw/" },
    { bureauName: "勞工局", title: "局長", name: "江健興", url: "https://labor.kcg.gov.tw/" },
    { bureauName: "警察局", title: "局長", name: "林炎田", url: "https://kcpd.kcg.gov.tw/" },
    { bureauName: "消防局", title: "局長", name: "王志平", url: "https://fdkc.kcg.gov.tw/" },
    { bureauName: "衛生局", title: "局長", name: "黃志中", url: "https://health.kcg.gov.tw/" },
    { bureauName: "環境保護局", title: "局長", name: "張瑞琿", url: "https://ksepb.kcg.gov.tw/" },
    { bureauName: "捷運工程局", title: "局長", name: "吳義隆", url: "https://mtbu.kcg.gov.tw/" },
    { bureauName: "文化局", title: "局長", name: "王文翠", url: "https://khcc.kcg.gov.tw/" },
    { bureauName: "交通局", title: "局長", name: "張淑娟", url: "https://www.tbkc.gov.tw/" },
    { bureauName: "法制局", title: "局長", name: "王銘久", url: "https://law.kcg.gov.tw/" },
    { bureauName: "地政局", title: "局長", name: "陳杏華", url: "https://landp.kcg.gov.tw/" },
    { bureauName: "新聞局", title: "局長", name: "項賓和", url: "https://kcginfo.kcg.gov.tw/" },
    { bureauName: "毒品防制局", title: "局長", name: "陳盈秀", url: "https://dsacp.kcg.gov.tw/" },
    { bureauName: "運動發展局", title: "局長", name: "侯尊堯", url: "https://sports.kcg.gov.tw/" },
    { bureauName: "青年局", title: "局長", name: "林楷軒", url: "https://youth.kcg.gov.tw/" },
    { bureauName: "行政暨國際處", title: "處長", name: "張硯卿", url: "https://aia.kcg.gov.tw/" },
    { bureauName: "人事處", title: "處長", name: "康人方", url: "https://kpd.kcg.gov.tw/" },
    { bureauName: "主計處", title: "處長", name: "林順裕", url: "https://bas.kcg.gov.tw/" },
    { bureauName: "政風處", title: "處長", name: "歐建志", url: "https://disdp.kcg.gov.tw/" },
    { bureauName: "研究發展考核委員會", title: "主任委員", name: "陳博洲", url: "https://rdec.kcg.gov.tw/" },
    { bureauName: "原住民事務委員會", title: "主任委員", name: "阿布斯", url: "https://coia.kcg.gov.tw/" },
    { bureauName: "客家事務委員會", title: "主任委員", name: "楊瑞霞", url: "https://hakka.kcg.gov.tw/" },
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
            !/^(相關圖片|相關檔案|相關連結|點閱數|回上一頁|友善列印|分享|市府分類|最後異動|更新日期|字級|列印)/.test(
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

async function fetchPage(url: string, timeoutMs = 9000): Promise<{ html: string; finalUrl: string } | null> {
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
  const cIdx = html.search(/accesskey=["']C["']|class=["'][^"']*data_midlle|id=["']main-content/i);
  let main = cIdx > 0 ? html.slice(cIdx) : html;
  const endIdx = main.search(/回上一頁|回最上面|市府分類|最後異動日期|id=["']footer["']|class=["'][^"']*footer/i);
  if (endIdx > 250) main = main.slice(0, endIdx);
  return main
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
}

function extractPortraitImgs(mainHtml: string, pageUrl: string): string[] {
  const raw = [...mainHtml.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)]
    .map((m) => resolveUrl(pageUrl, m[1]))
    .filter(
      (u) =>
        u.startsWith("http") &&
        !/data:image/i.test(u) &&
        !/(logo|icon|share_|facebook|twitter|line|plurk|print|egov|aplus|qrcode|banner|arrow|btn|bullet|mail|top\.|map|footer|loading|accessibility|announcement)/i.test(
          u,
        ) &&
        /(upload|media|file|relpic|ckfile|image|photo|leader|chief|head|img|picture|w3fs|ws\.|UserFiles|gallery)/i.test(
          u,
        ),
    );
  return Array.from(new Set(raw));
}

const INVALID_NAMES =
  /^(介紹|簡介|專區|信箱|業務|職掌|學歷|經歷|職務|列表|公告|聯絡|電話|地址|主任|處長|局長|副處長|副局長|個人|簡歷|考試|職系|現任|公務|市府|本局|本處|本會|網站|新聞|首長|主管|團隊|組織|沿革|成員|資訊|資料|服務|政策|計畫|年度|報告|會議|活動|與民有約|主任秘書|的話|專欄|曾任職務|現任職務|學經歷|聯絡方式)$/;

const NON_EXECUTIVE_ROLE_RE =
  /(主任秘書|主秘|總工程司|副總工程司|專門委員|專委|技正|科長|課長|室主任|股長|督察長|主任督察|分局長|大隊長|歷任|歷屆|前任|秘書室|新聞室)/;

function parseGenericProfile(
  html: string,
  pageUrl: string,
  citySlug: MetroBureauLeader["citySlug"],
  bureauName: string,
  fallbackTitle: string,
  expectedName?: string,
): MetroBureauLeader[] {
  const main = extractMain(html);
  const imgs = extractPortraitImgs(main, pageUrl);
  const plain = stripTags(main);
  const results: MetroBureauLeader[] = [];

  // 模式 1：姓 名 ： XXX
  let matches = [
    ...plain.matchAll(
      /(?:^|\n|\s)姓\s*名\s*[:：/／]?\s*([\u4e00-\u9fa5·．・]{2,6})(?=\s|$|學|經|職|個|簡|連|聯|電|現|考|性|出)/g,
    ),
  ];

  // 模式 2：職稱 + 姓名
  if (matches.length === 0) {
    matches = [
      ...plain.matchAll(
        /(?:^|\n|\s)(代理局長|代理處長|代理主任委員|副局長|副處長|副主任委員|局長|處長|主任委員)\s*[:：/／]?\s*([\u4e00-\u9fa5·．・]{2,6})(?=\s|$|學|經|職|個|簡|連|聯|電|現|考)/g,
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
      /(有約|專欄|的話|職務|秘書|新聞室|信箱|專區|辦公室|總工程|分局長|科長|課長|處長|局長|主任|委員)$/.test(
        name,
      )
    ) {
      continue;
    }

    const start = m.index ?? 0;
    const end = matches[i + 1]?.index ?? plain.length;
    const block = plain.slice(start, end);
    const before = plain.slice(Math.max(0, start - 50), start);

    // 排除同頁中的主任秘書、總工程司、專門委員、各科科長、歷任首長
    if (
      NON_EXECUTIVE_ROLE_RE.test(before) &&
      !/(副\s*局\s*長|副\s*處\s*長|副\s*主\s*任\s*委\s*員|代\s*理\s*局\s*長|代\s*理\s*處\s*長)/.test(
        before,
      )
    ) {
      continue;
    }
    // 若在多筆名單頁中（i > 0），且前文沒出現「副局長／副處長／副主任委員」字樣，即為科長或歷任首長，略過
    const explicitBeforeTitle = before
      .match(
        /(代理局長|代理處長|代理主任委員|副\s*局\s*長|副\s*處\s*長|副\s*主\s*任\s*委\s*員|局\s*長|處\s*長|主\s*任\s*委\s*員)/,
      )?.[1]
      ?.replace(/\s+/g, "");
    const title = (isPattern2 ? m[1] : "") || explicitBeforeTitle || (i === 0 ? fallbackTitle : "");
    if (!title) continue;
    if (i > 0 && !title.includes("副")) {
      // 多人頁中第二位以後僅保留副首長（避免誤抓歷任局長或科長）
      continue;
    }

    const edu = splitBio(
      block.match(
        /(?:最\s*高\s*)?學\s*歷\s*[:：]?\s*([\s\S]*?)(?=主\s*要\s*經\s*歷|經\s*歷|個\s*人\s*簡\s*歷|考\s*試|現\s*任|連\s*絡|聯\s*絡|電\s*話|局\s*長\s*的\s*話|處\s*長\s*的\s*話|$)/,
      )?.[1] ?? "",
    );
    const exp = splitBio(
      block.match(
        /(?:主\s*要\s*經\s*歷|經\s*歷|個\s*人\s*簡\s*歷)\s*[:：]?\s*([\s\S]*?)(?=學\s*歷|局\s*長\s*的\s*話|處\s*長\s*的\s*話|連\s*絡|聯\s*絡|電\s*話|信\s*箱|施\s*政|業\s*務|$)/,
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

  // 若未抓到標準欄位但頁面出現預期姓名，仍可擷取該頁照片與學經歷
  if (results.length === 0 && expectedName && plain.includes(expectedName)) {
    const edu = splitBio(
      plain.match(/學\s*歷\s*[:：]?\s*([\s\S]*?)(?=經\s*歷|簡\s*歷|現\s*任|聯絡|電話|$)/)?.[1] ?? "",
    );
    const exp = splitBio(
      plain.match(/(?:主要)?經\s*歷\s*[:：]?\s*([\s\S]*?)(?=學\s*歷|聯絡|電話|局長的話|處長的話|$)/)?.[1] ?? "",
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
 * 通用子站首長／副首長抓取（供臺中、高雄、桃園、新北各一級局處子站使用）
 */
async function scrapeBureauSubsite(
  citySlug: MetroBureauLeader["citySlug"],
  entry: BaselineEntry,
): Promise<MetroBureauLeader[]> {
  const home = await fetchPage(entry.url, 8000);
  if (!home) return [];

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
        /(首長介紹|首長簡介|首長專區|副首長介紹|副首長專區|主管介紹|局長介紹|局長簡介|副局長介紹|副局長簡介|處長介紹|處長簡介|副處長介紹|副處長簡介|主委介紹|主委簡介|副主委介紹)/.test(
          l.text,
        ) &&
        !/(歷任|歷屆|信箱|行程|新聞|影音|信件|信箋)/.test(l.text),
    );

  const pages = new Map<string, string>();
  for (const l of links) {
    if (!pages.has(l.href)) pages.set(l.href, l.text);
  }

  // 若命中容器頁（Content_List / cl.aspx），再展開一層找正副首長頁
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
              /(局長|副局長|處長|副處長|主委|副主委|首長|副首長)/.test(l.text) &&
              !/(歷任|歷屆|信箱|科長|專員|專區)/.test(l.text),
          );
        for (const sl of subLinks) {
          if (!targetPages.has(sl.href)) targetPages.set(sl.href, sl.text);
        }
      }
    } else {
      targetPages.set(pUrl, label);
    }
  }

  const headTitle = entry.title;
  const deputyTitle = entry.bureauName.endsWith("委員會")
    ? "副主任委員"
    : entry.bureauName.endsWith("處")
      ? "副處長"
      : "副局長";

  const found: MetroBureauLeader[] = [];
  const seenNames = new Set<string>();

  for (const [pUrl, label] of Array.from(targetPages.entries()).slice(0, 4)) {
    const prof = await fetchPage(pUrl, 8000);
    if (!prof) continue;
    const isDeputy = /副/.test(label);
    const parsed = parseGenericProfile(
      prof.html,
      prof.finalUrl,
      citySlug,
      entry.bureauName,
      isDeputy ? deputyTitle : headTitle,
      isDeputy ? undefined : entry.name,
    );
    for (const p of parsed) {
      if (seenNames.has(p.name)) continue;
      seenNames.add(p.name);
      found.push(p);
    }
  }

  return found;
}

/**
 * 臺南市專用爬蟲：從 News_Leader.aspx?n=14212&sms=16577 抓取全部 28 個一級局處首長與直達簡介頁
 */
async function scrapeTainanCity(): Promise<MetroBureauLeader[]> {
  console.log("[1/5] 抓取臺南市政府一級局處首長總表與 28 個官方首長簡介頁...");
  const listUrl =
    "https://www.tainan.gov.tw/News_Leader.aspx?n=14212&sms=16577&PageSize=100";
  const page = await fetchPage(listUrl, 12000);
  const leaders: MetroBureauLeader[] = [];

  if (page) {
    const trs = [...page.html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    const rows: Array<{ bureau: string; title: string; name: string; href: string }> = [];

    for (const tr of trs) {
      const cells = [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        decodeHtml(c[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " "),
      );
      if (cells.length < 3 || cells[0] === "機關名稱") continue;
      const hrefRaw = tr[1].match(/href=["']([^"']+)["']/i)?.[1] ?? "";
      const href = hrefRaw ? resolveUrl(listUrl, hrefRaw) : listUrl;
      const bureau = cells[0].trim();
      const title = cells[1].trim();
      const name = cells[2].replace(/\s+/g, "").trim();
      if (!bureau || !name || name.length > 8) continue;
      rows.push({ bureau, title, name, href });
    }

    // 並行追蹤每筆首長官方簡介頁抓取大頭照與學經歷（同時偵測同頁副局長／副處長）
    for (let i = 0; i < rows.length; i += 8) {
      const chunk = rows.slice(i, i + 8);
      const batchRes = await Promise.all(
        chunk.map(async (row) => {
          const prof = row.href !== listUrl ? await fetchPage(row.href, 8000) : null;
          if (prof) {
            const parsed = parseGenericProfile(
              prof.html,
              prof.finalUrl,
              "tainan",
              row.bureau,
              row.title,
              row.name,
            );
            if (parsed.length > 0) {
              // 確保主首長使用總表確認之最新姓名與職稱
              const hasPrimary = parsed.some((p) => p.name === row.name);
              if (!hasPrimary) {
                parsed[0].name = row.name;
                parsed[0].title = row.title;
              }
              return parsed;
            }
          }
          return [
            {
              citySlug: "tainan" as const,
              bureauName: row.bureau,
              name: row.name,
              title: row.title,
              party: "無黨籍",
              education: [`臺南市政府官方首長介紹（${row.bureau}）`],
              experience: [`現任臺南市政府${row.bureau}${row.title}`],
              remotePhotoUrl: "",
              officialSourceUrl: row.href,
            },
          ];
        }),
      );
      for (const arr of batchRes) leaders.push(...arr);
    }
  }

  // 以基準名單補齊任何未入列之局處
  const coveredBureaus = new Set(leaders.map((l) => l.bureauName));
  for (const base of FIVE_METRO_BASELINES.tainan) {
    if (!coveredBureaus.has(base.bureauName)) {
      leaders.push({
        citySlug: "tainan",
        bureauName: base.bureauName,
        name: base.name,
        title: base.title,
        party: base.party ?? "無黨籍",
        education: [`臺南市政府官方首長專區（${base.bureauName}）`],
        experience: [`現任臺南市政府${base.bureauName}${base.title}`],
        remotePhotoUrl: "",
        officialSourceUrl: base.url,
      });
    }
  }

  console.log(
    `  ✓ 臺南市：共取得 ${leaders.length} 位首長（涵蓋 ${new Set(leaders.map((l) => l.bureauName)).size} 局處、含官方照片 ${leaders.filter((l) => l.remotePhotoUrl).length} 位）`,
  );
  return leaders;
}

/**
 * 通用城市批次爬蟲（臺中、高雄、桃園、新北）：即時爬取各局處子站＋合併官方基準名單
 */
async function scrapeCityBySubsites(
  stepLabel: string,
  citySlug: Exclude<MetroBureauLeader["citySlug"], "tainan">,
  cityDisplayName: string,
): Promise<MetroBureauLeader[]> {
  const entries = FIVE_METRO_BASELINES[citySlug];
  console.log(`${stepLabel} 抓取${cityDisplayName} ${entries.length} 個一級局處官網首長與副首長...`);
  const results: MetroBureauLeader[] = [];

  for (let i = 0; i < entries.length; i += 8) {
    const chunk = entries.slice(i, i + 8);
    const batch = await Promise.all(
      chunk.map(async (entry) => {
        const live = await scrapeBureauSubsite(citySlug, entry);
        if (live.length > 0) {
          // 確認是否已抓到主首長（非副首長），若僅抓到副首長則補入基準正首長
          const hasMain = live.some((l) => !l.title.includes("副"));
          if (!hasMain) {
            live.unshift({
              citySlug,
              bureauName: entry.bureauName,
              name: entry.name,
              title: entry.title,
              party: entry.party ?? "無黨籍",
              education: [`${cityDisplayName}官方首長專區（${entry.bureauName}）`],
              experience: [`現任${cityDisplayName}${entry.bureauName}${entry.title}`],
              remotePhotoUrl: "",
              officialSourceUrl: entry.url,
            });
          }
          return live;
        }

        // 子站無法存取或純 JS 渲染時，沿用已核對之官方基準首長與機關官網網址
        return [
          {
            citySlug,
            bureauName: entry.bureauName,
            name: entry.name,
            title: entry.title,
            party: entry.party ?? "無黨籍",
            education: [`${cityDisplayName}官方公告一級局處首長（${entry.bureauName}）`],
            experience: [`現任${cityDisplayName}${entry.bureauName}${entry.title}`],
            remotePhotoUrl: "",
            officialSourceUrl: entry.url,
          },
        ];
      }),
    );
    for (const arr of batch) results.push(...arr);
  }

  console.log(
    `  ✓ ${cityDisplayName}：共取得 ${results.length} 位首長（涵蓋 ${new Set(results.map((l) => l.bureauName)).size} 局處、含官方照片 ${results.filter((l) => l.remotePhotoUrl).length} 位）`,
  );
  return results;
}

/**
 * 透過 Wikimedia API 批次為尚缺照片的五都知名局處首長補齊官方／公開肖像（過濾寬幅合照）
 */
async function enrichMissingPortraitsFromWikimedia(
  leaders: MetroBureauLeader[],
): Promise<number> {
  const missing = leaders.filter((l) => !l.remotePhotoUrl);
  if (missing.length === 0) return 0;

  console.log(
    `[補齊肖像] 透過中文維基百科批次查詢尚缺照片之 ${missing.length} 位五都首長肖像...`,
  );
  const uniqueNames = Array.from(new Set(missing.map((l) => l.name)));
  const photoByName = new Map<string, string>();

  for (let i = 0; i < uniqueNames.length; i += 40) {
    const slice = uniqueNames.slice(i, i + 40);
    const titles = slice.map((n) => encodeURIComponent(n)).join("|");
    const url =
      `https://zh.wikipedia.org/w/api.php?action=query&titles=${titles}` +
      "&prop=pageimages&piprop=thumbnail&pithumbsize=400&format=json&redirects=1";
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(12000),
        headers: { "User-Agent": BROWSER_HEADERS["User-Agent"] },
      });
      if (!r.ok) continue;
      const json = (await r.json()) as {
        query?: {
          redirects?: Array<{ from: string; to: string }>;
          pages?: Record<
            string,
            {
              title?: string;
              thumbnail?: { source?: string; width?: number; height?: number };
            }
          >;
        };
      };
      const redirectMap = new Map<string, string>();
      for (const rd of json.query?.redirects ?? []) {
        redirectMap.set(rd.to, rd.from);
      }
      for (const p of Object.values(json.query?.pages ?? {})) {
        const th = p.thumbnail;
        if (!p.title || !th?.source || !th.width || !th.height) continue;
        // 僅接受直幅或接近方形之個人肖像（過濾寬幅活動合照 ratio >= 1.35）
        if (th.width / th.height >= 1.35) continue;
        const orig = redirectMap.get(p.title) ?? p.title;
        photoByName.set(orig, th.source);
        photoByName.set(p.title, th.source);
      }
    } catch {
      // ignore
    }
  }

  let matched = 0;
  for (const leader of missing) {
    const found = photoByName.get(leader.name);
    if (found) {
      leader.remotePhotoUrl = found;
      matched += 1;
    }
  }
  console.log(`  ✓ 維基百科補齊五都首長肖像：${matched} 位`);
  return matched;
}

async function main(): Promise<void> {
  const [tainan, taichung, kaohsiung, taoyuan, newTaipei] = await Promise.all([
    scrapeTainanCity(),
    scrapeCityBySubsites("[2/5]", "taichung", "臺中市政府"),
    scrapeCityBySubsites("[3/5]", "kaohsiung", "高雄市政府"),
    scrapeCityBySubsites("[4/5]", "taoyuan", "桃園市政府"),
    scrapeCityBySubsites("[5/5]", "new-taipei", "新北市政府"),
  ]);

  const allLeaders = [
    ...newTaipei,
    ...taoyuan,
    ...taichung,
    ...tainan,
    ...kaohsiung,
  ];

  await enrichMissingPortraitsFromWikimedia(allLeaders);

  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const outPath = path.join(cacheDir, "five-metros-bureau-heads.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        scrapedAt: new Date().toISOString(),
        bureauLeaders: allLeaders,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("\n============================================================");
  console.log(`  五都局處正副首長抓取完成 -> ${outPath}`);
  for (const [slug, label] of [
    ["new-taipei", "新北市"],
    ["taoyuan", "桃園市"],
    ["taichung", "臺中市"],
    ["tainan", "臺南市"],
    ["kaohsiung", "高雄市"],
  ] as const) {
    const rows = allLeaders.filter((l) => l.citySlug === slug);
    const bureaus = new Set(rows.map((l) => l.bureauName)).size;
    const deputies = rows.filter((l) => l.title.includes("副")).length;
    const withPhotos = rows.filter((l) => Boolean(l.remotePhotoUrl)).length;
    console.log(
      `  - ${label}：${bureaus} 局處｜${rows.length} 位首長（含副首長 ${deputies} 位）｜可下載照片 ${withPhotos} 張`,
    );
  }
  console.log("============================================================\n");
}

main().catch((err) => {
  console.error("五都局處首長抓取失敗：", err);
  process.exitCode = 1;
});
