/**
 * Phase 4A 第一棒：六都 158 個區公所（臺北市 12、新北市 29、桃園市 13、臺中市 29、臺南市 37、高雄市 38）
 * 與現任區長官方資料／人像抓取腳本
 *
 * - 主資料源：內政部民政司「地方公職人員資訊專區」
 *   - TYP=KND0009（直轄市山地原住民區長：新北烏來、桃園復興、臺中和平、高雄茂林／桃源／那瑪夏 6 區民選區長）
 *   - TYP=KND0010（直轄市區長：其餘 152 區官派區長，含實名、學歷、簡歷、辦公地址電話與官方正面肖像）
 * - 輔資料源：六都各市政府民政局／人事處公所名錄與區公所官網（補齊各區公所官方網址，並對內政部尚缺或異動空缺之區做即時備援補齊）
 * - 輸出至 scripts/.cache/townships-metros.json，絕不自創 SVG，無照片者留空由前端降級字首方塊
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

export type MetroCitySlug =
  | "taipei"
  | "new-taipei"
  | "taoyuan"
  | "taichung"
  | "tainan"
  | "kaohsiung";

export interface ScrapedDistrictRecord {
  citySlug: MetroCitySlug;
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

interface DistrictSeed {
  citySlug: MetroCitySlug;
  cityName: string;
  districtSlug: string;
  districtName: string;
  officeUrl: string;
  khhManagerId?: string;
  isIndigenous?: boolean;
}

// =============================================================================
// 1. 六都 158 區法定清單與區公所官方網址
// =============================================================================

const SIX_METROS_SEEDS: DistrictSeed[] = [
  // --- 臺北市（12 區）---
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "songshan", districtName: "松山區", officeUrl: "https://ssdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "xinyi", districtName: "信義區", officeUrl: "https://xydo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "daan", districtName: "大安區", officeUrl: "https://dado.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "zhongshan", districtName: "中山區", officeUrl: "https://zsdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "zhongzheng", districtName: "中正區", officeUrl: "https://zzdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "datong", districtName: "大同區", officeUrl: "https://dtdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "wanhua", districtName: "萬華區", officeUrl: "https://whdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "wenshan", districtName: "文山區", officeUrl: "https://wsdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "nangang", districtName: "南港區", officeUrl: "https://ngdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "neihu", districtName: "內湖區", officeUrl: "https://nhdo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "shilin", districtName: "士林區", officeUrl: "https://sldo.gov.taipei/" },
  { citySlug: "taipei", cityName: "臺北市", districtSlug: "beitou", districtName: "北投區", officeUrl: "https://btdo.gov.taipei/" },

  // --- 新北市（29 區，含烏來山地原住民區）---
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "banqiao", districtName: "板橋區", officeUrl: "https://www.banqiao.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "sanchong", districtName: "三重區", officeUrl: "https://www.sanchong.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "zhonghe", districtName: "中和區", officeUrl: "https://www.zhonghe.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "yonghe", districtName: "永和區", officeUrl: "https://www.yonghe.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "xinzhuang", districtName: "新莊區", officeUrl: "https://www.xinzhuang.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "xindian", districtName: "新店區", officeUrl: "https://www.xindian.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "shulin", districtName: "樹林區", officeUrl: "https://www.shulin.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "yingge", districtName: "鶯歌區", officeUrl: "https://www.yingge.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "sanxia", districtName: "三峽區", officeUrl: "https://www.sanxia.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "tamsui", districtName: "淡水區", officeUrl: "https://www.tamsui.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "xizhi", districtName: "汐止區", officeUrl: "https://www.xizhi.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "ruifang", districtName: "瑞芳區", officeUrl: "https://www.ruifang.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "tucheng", districtName: "土城區", officeUrl: "https://www.tucheng.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "luzhou", districtName: "蘆洲區", officeUrl: "https://www.luzhou.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "wugu", districtName: "五股區", officeUrl: "https://www.wugu.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "taishan", districtName: "泰山區", officeUrl: "https://www.taishan.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "linkou", districtName: "林口區", officeUrl: "https://www.linkou.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "shenkeng", districtName: "深坑區", officeUrl: "https://www.shenkeng.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "shiding", districtName: "石碇區", officeUrl: "https://www.shiding.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "pinglin", districtName: "坪林區", officeUrl: "https://www.pinglin.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "sanzhi", districtName: "三芝區", officeUrl: "https://www.sanzhi.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "shimen", districtName: "石門區", officeUrl: "https://www.shimen.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "bali", districtName: "八里區", officeUrl: "https://www.bali.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "pingxi", districtName: "平溪區", officeUrl: "https://www.pingxi.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "shuangxi", districtName: "雙溪區", officeUrl: "https://www.shuangxi.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "gongliao", districtName: "貢寮區", officeUrl: "https://www.gongliao.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "jinshan", districtName: "金山區", officeUrl: "https://www.jinshan.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "wanli", districtName: "萬里區", officeUrl: "https://www.wanli.ntpc.gov.tw/" },
  { citySlug: "new-taipei", cityName: "新北市", districtSlug: "wulai", districtName: "烏來區", officeUrl: "https://www.wulai.ntpc.gov.tw/", isIndigenous: true },

  // --- 桃園市（13 區，含復興山地原住民區）---
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "taoyuan", districtName: "桃園區", officeUrl: "https://www.tao.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "zhongli", districtName: "中壢區", officeUrl: "https://www.zhongli.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "pingzhen", districtName: "平鎮區", officeUrl: "https://www.pingzhen.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "bade", districtName: "八德區", officeUrl: "https://www.bade.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "yangmei", districtName: "楊梅區", officeUrl: "https://www.yangmei.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "daxi", districtName: "大溪區", officeUrl: "https://www.daxi.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "luzhu", districtName: "蘆竹區", officeUrl: "https://www.luzhu.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "dayuan", districtName: "大園區", officeUrl: "https://www.dayuan.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "guishan", districtName: "龜山區", officeUrl: "https://www.guishan.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "longtan", districtName: "龍潭區", officeUrl: "https://www.longtan.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "xinwu", districtName: "新屋區", officeUrl: "https://www.xinwu.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "guanyin", districtName: "觀音區", officeUrl: "https://www.guanyin.tycg.gov.tw/" },
  { citySlug: "taoyuan", cityName: "桃園市", districtSlug: "fuxing", districtName: "復興區", officeUrl: "https://www.fuxing.tycg.gov.tw/", isIndigenous: true },

  // --- 臺中市（29 區，含和平山地原住民區）---
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "central", districtName: "中區", officeUrl: "https://www.central.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "east", districtName: "東區", officeUrl: "https://www.east.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "south", districtName: "南區", officeUrl: "https://www.south.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "west", districtName: "西區", officeUrl: "https://www.west.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "north", districtName: "北區", officeUrl: "https://www.north.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "beitun", districtName: "北屯區", officeUrl: "https://www.beitun.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "xitun", districtName: "西屯區", officeUrl: "https://www.xitun.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "nantun", districtName: "南屯區", officeUrl: "https://www.nantun.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "taiping", districtName: "太平區", officeUrl: "https://www.taiping.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "dali", districtName: "大里區", officeUrl: "https://www.dali.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "wufeng", districtName: "霧峰區", officeUrl: "https://www.wufeng.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "wuri", districtName: "烏日區", officeUrl: "https://www.wuri.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "fengyuan", districtName: "豐原區", officeUrl: "https://www.fengyuan.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "houli", districtName: "后里區", officeUrl: "https://www.houli.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "shigang", districtName: "石岡區", officeUrl: "https://www.shigang.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "dongshi", districtName: "東勢區", officeUrl: "https://www.dongshi.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "heping", districtName: "和平區", officeUrl: "https://www.heping.taichung.gov.tw/", isIndigenous: true },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "xinshe", districtName: "新社區", officeUrl: "https://www.xinshe.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "tanzi", districtName: "潭子區", officeUrl: "https://www.tanzi.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "daya", districtName: "大雅區", officeUrl: "https://www.daya.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "shengang", districtName: "神岡區", officeUrl: "https://www.shengang.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "dadu", districtName: "大肚區", officeUrl: "https://www.dadu.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "shalu", districtName: "沙鹿區", officeUrl: "https://www.shalu.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "longjing", districtName: "龍井區", officeUrl: "https://www.longjing.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "wuqi", districtName: "梧棲區", officeUrl: "https://www.wuqi.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "qingshui", districtName: "清水區", officeUrl: "https://www.qingshui.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "dajia", districtName: "大甲區", officeUrl: "https://www.dajia.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "waipu", districtName: "外埔區", officeUrl: "https://www.waipu.taichung.gov.tw/" },
  { citySlug: "taichung", cityName: "臺中市", districtSlug: "daan", districtName: "大安區", officeUrl: "https://www.daan.taichung.gov.tw/" },

  // --- 臺南市（37 區）---
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "xinying", districtName: "新營區", officeUrl: "https://xinying.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "yanshui", districtName: "鹽水區", officeUrl: "https://web.tainan.gov.tw/ysdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "baihe", districtName: "白河區", officeUrl: "https://baihe.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "liuying", districtName: "柳營區", officeUrl: "https://web.tainan.gov.tw/lydo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "houbi", districtName: "後壁區", officeUrl: "https://web.tainan.gov.tw/hbdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "dongshan", districtName: "東山區", officeUrl: "https://web.tainan.gov.tw/dsdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "madou", districtName: "麻豆區", officeUrl: "https://madou.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "xiaying", districtName: "下營區", officeUrl: "https://web.tainan.gov.tw/xydo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "liujia", districtName: "六甲區", officeUrl: "https://web.tainan.gov.tw/ljdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "guantian", districtName: "官田區", officeUrl: "https://web.tainan.gov.tw/gtdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "danei", districtName: "大內區", officeUrl: "https://web.tainan.gov.tw/dndo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "jiali", districtName: "佳里區", officeUrl: "https://jiali.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "xuejia", districtName: "學甲區", officeUrl: "https://web.tainan.gov.tw/sjdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "xigang", districtName: "西港區", officeUrl: "https://web.tainan.gov.tw/sgdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "qigu", districtName: "七股區", officeUrl: "https://web.tainan.gov.tw/cgdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "jiangjun", districtName: "將軍區", officeUrl: "https://web.tainan.gov.tw/jjdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "beimen", districtName: "北門區", officeUrl: "https://beimen.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "xinhua", districtName: "新化區", officeUrl: "https://web.tainan.gov.tw/shdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "shanhua", districtName: "善化區", officeUrl: "https://shanhua.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "xinshi", districtName: "新市區", officeUrl: "https://web.tainan.gov.tw/ssdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "anding", districtName: "安定區", officeUrl: "https://web.tainan.gov.tw/addo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "shanshang", districtName: "山上區", officeUrl: "https://shanshang.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "yujing", districtName: "玉井區", officeUrl: "https://web.tainan.gov.tw/yjdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "nanxi", districtName: "楠西區", officeUrl: "https://web.tainan.gov.tw/nsdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "nanhua", districtName: "南化區", officeUrl: "https://web.tainan.gov.tw/nhdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "zuozhen", districtName: "左鎮區", officeUrl: "https://web.tainan.gov.tw/zzdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "rende", districtName: "仁德區", officeUrl: "https://rende.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "guiren", districtName: "歸仁區", officeUrl: "https://web.tainan.gov.tw/grdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "guanmiao", districtName: "關廟區", officeUrl: "https://guanmiao.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "longqi", districtName: "龍崎區", officeUrl: "https://web.tainan.gov.tw/lcdo/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "yongkang", districtName: "永康區", officeUrl: "https://www.yongkangcity.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "east", districtName: "東區", officeUrl: "https://tneast.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "south", districtName: "南區", officeUrl: "https://tnsouth.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "north", districtName: "北區", officeUrl: "https://tnnorth.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "annan", districtName: "安南區", officeUrl: "https://annan.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "anping", districtName: "安平區", officeUrl: "https://anping.tainan.gov.tw/" },
  { citySlug: "tainan", cityName: "臺南市", districtSlug: "westcentral", districtName: "中西區", officeUrl: "https://westcentral.tainan.gov.tw/" },

  // --- 高雄市（38 區，含茂林、桃源、那瑪夏 3 個山地原住民區）---
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "yancheng", districtName: "鹽埕區", officeUrl: "https://yancheng.kcg.gov.tw/", khhManagerId: "397510000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "gushan", districtName: "鼓山區", officeUrl: "https://gushan.kcg.gov.tw/", khhManagerId: "397520000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "zuoying", districtName: "左營區", officeUrl: "https://zuoying.kcg.gov.tw/", khhManagerId: "397530000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "nanzi", districtName: "楠梓區", officeUrl: "https://nanzi.kcg.gov.tw/", khhManagerId: "397540000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "sanmin", districtName: "三民區", officeUrl: "https://sanmin.kcg.gov.tw/", khhManagerId: "397550000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "xinxing", districtName: "新興區", officeUrl: "https://xinxing.kcg.gov.tw/", khhManagerId: "397560000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "qianjin", districtName: "前金區", officeUrl: "https://qianjin.kcg.gov.tw/", khhManagerId: "397570000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "lingya", districtName: "苓雅區", officeUrl: "https://lingya.kcg.gov.tw/", khhManagerId: "397580000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "qianzhen", districtName: "前鎮區", officeUrl: "https://qianzhen.kcg.gov.tw/", khhManagerId: "397590000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "qijin", districtName: "旗津區", officeUrl: "https://qijin.kcg.gov.tw/", khhManagerId: "397600000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "xiaogang", districtName: "小港區", officeUrl: "https://xiaogang.kcg.gov.tw/", khhManagerId: "397610000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "fongshan", districtName: "鳳山區", officeUrl: "https://fongshan.kcg.gov.tw/", khhManagerId: "397620000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "gangshan", districtName: "岡山區", officeUrl: "https://gangshan.kcg.gov.tw/", khhManagerId: "397630000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "qishan", districtName: "旗山區", officeUrl: "https://qishan.kcg.gov.tw/", khhManagerId: "397640000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "meinong", districtName: "美濃區", officeUrl: "https://meinong.kcg.gov.tw/", khhManagerId: "397650000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "linyuan", districtName: "林園區", officeUrl: "https://linyuan.kcg.gov.tw/", khhManagerId: "397660000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "daliao", districtName: "大寮區", officeUrl: "https://daliao.kcg.gov.tw/", khhManagerId: "397670000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "dashu", districtName: "大樹區", officeUrl: "https://dashu.kcg.gov.tw/", khhManagerId: "397680000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "renwu", districtName: "仁武區", officeUrl: "https://renwu.kcg.gov.tw/", khhManagerId: "397690000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "dashe", districtName: "大社區", officeUrl: "https://dashe.kcg.gov.tw/", khhManagerId: "397700000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "niaosong", districtName: "鳥松區", officeUrl: "https://niaosong.kcg.gov.tw/", khhManagerId: "397710000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "qiaotou", districtName: "橋頭區", officeUrl: "https://qiaotou.kcg.gov.tw/", khhManagerId: "397720000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "yanchao", districtName: "燕巢區", officeUrl: "https://yanchao.kcg.gov.tw/", khhManagerId: "397730000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "tianliao", districtName: "田寮區", officeUrl: "https://tianliao.kcg.gov.tw/", khhManagerId: "397740000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "alian", districtName: "阿蓮區", officeUrl: "https://alian.kcg.gov.tw/", khhManagerId: "397750000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "luzhu", districtName: "路竹區", officeUrl: "https://luzhu.kcg.gov.tw/", khhManagerId: "397760000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "hunei", districtName: "湖內區", officeUrl: "https://hunei.kcg.gov.tw/", khhManagerId: "397770000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "qieding", districtName: "茄萣區", officeUrl: "https://qieding.kcg.gov.tw/", khhManagerId: "397780000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "yongan", districtName: "永安區", officeUrl: "https://yongan.kcg.gov.tw/", khhManagerId: "397790000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "mituo", districtName: "彌陀區", officeUrl: "https://mituo.kcg.gov.tw/", khhManagerId: "397800000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "ziguan", districtName: "梓官區", officeUrl: "https://ziguan.kcg.gov.tw/", khhManagerId: "397810000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "liugui", districtName: "六龜區", officeUrl: "https://liugui.kcg.gov.tw/", khhManagerId: "397820000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "jiaxian", districtName: "甲仙區", officeUrl: "https://jiaxian.kcg.gov.tw/", khhManagerId: "397830000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "shanlin", districtName: "杉林區", officeUrl: "https://shanlin.kcg.gov.tw/", khhManagerId: "397840000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "neimen", districtName: "內門區", officeUrl: "https://neimen.kcg.gov.tw/", khhManagerId: "397850000A" },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "maolin", districtName: "茂林區", officeUrl: "https://maolin.kcg.gov.tw/", khhManagerId: "397860000A", isIndigenous: true },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "taoyuan", districtName: "桃源區", officeUrl: "https://taoyuan.kcg.gov.tw/", khhManagerId: "397870000A", isIndigenous: true },
  { citySlug: "kaohsiung", cityName: "高雄市", districtSlug: "namaxia", districtName: "那瑪夏區", officeUrl: "https://namaxia.kcg.gov.tw/", khhManagerId: "397880000A", isIndigenous: true },
];

// =============================================================================
// 2. HTML 清理與內政部地方公職人員解析工具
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
  return s;
}

interface RawMoiDistrictChief {
  parentIdKey: string;
  cityName: string;
  districtName: string;
  agency: string;
  chiefName: string;
  chiefTitle: string;
  party: string;
  remotePhotoUrl: string;
  detailUrl: string;
  isIndigenous: boolean;
}

function parseMoiDistrictList(
  html: string,
  isIndigenous: boolean,
): RawMoiDistrictChief[] {
  const blocks = html.split('<div class="block">').slice(1);
  const results: RawMoiDistrictChief[] = [];

  for (const block of blocks) {
    const nameMatch = block.match(/<div class="caption">\s*<span>([^<]*)<\/span>/i);
    const locateMatch = block.match(/<div class="locate">\s*<span>([^<]*)<\/span>/i);
    const groupMatch = block.match(/<div class="group">\s*<span>([^<]*)<\/span>/i);
    const imgMatch = block.match(/<div class="img">[\s\S]*?<img[^>]+src="([^"]+)"/i);
    const linkMatch = block.match(/<a[^>]+href="([^"]*LocalOfficial_Content\.aspx[^"]*)"/i);
    const posBlock = block.match(/<div class="position">([\s\S]*?)<\/div>/i)?.[1] ?? "";
    const posSpans = [...posBlock.matchAll(/<span>([^<]*)<\/span>/gi)].map((m) =>
      decodeEntities(m[1]).trim(),
    );

    const chiefName = decodeEntities(nameMatch?.[1] ?? "").replace(/\s+/g, "");
    const rawLocate = decodeEntities(locateMatch?.[1] ?? "").replaceAll("台", "臺").trim();
    const agency = (posSpans[0] ?? "").replaceAll("台", "臺").trim();
    const rawTitle = (posSpans[1] ?? "區長").trim();

    if (!chiefName || !rawLocate) continue;

    // 拆解縣市與區名（locate 可能是「臺北市」或「臺北市大安區」，agency 可能是「臺北市大安區公所」或「大安區公所」）
    const combined = `${rawLocate} ${agency}`;
    const cityMatch = combined.match(/(臺北市|新北市|桃園市|臺中市|臺南市|高雄市)/);
    if (!cityMatch) continue;
    const cityName = cityMatch[1];

    // 拆解區名：先去除尾端「區公所／公所」，避免「中區區公所」「東區區公所」因貪婪比對誤抓成「中區區」
    const strippedAgency = agency
      .replace(cityName, "")
      .replace(/區?公所$/, "")
      .trim();
    const rawDist =
      strippedAgency ||
      rawLocate.replace(cityName, "").replace(/區?公所$/, "").trim();
    const districtName = rawDist
      ? rawDist.endsWith("區")
        ? rawDist
        : `${rawDist}區`
      : "";
    if (!districtName || !/^[\u4e00-\u9fa5]{1,3}區$/.test(districtName)) continue;

    const party = isIndigenous
      ? normalizeParty(decodeEntities(groupMatch?.[1] ?? "無"))
      : "無黨籍";

    let remotePhotoUrl = (imgMatch?.[1] ?? "").trim();
    if (remotePhotoUrl.startsWith("/")) {
      remotePhotoUrl = `${MOI_BASE}${remotePhotoUrl}`;
    }
    remotePhotoUrl = remotePhotoUrl.replace(/^http:\/\//i, "https://");
    // 排除內政部預設無照片佔位圖（如 nopic / default）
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
      `dist-${cityName}-${districtName}-${chiefName}`;

    results.push({
      parentIdKey,
      cityName,
      districtName,
      agency: agency || `${cityName}${districtName}公所`,
      chiefName,
      chiefTitle: rawTitle.includes("代理") ? "代理區長" : "區長",
      party,
      remotePhotoUrl,
      detailUrl,
      isIndigenous,
    });
  }

  return results;
}

interface MoiDetailRecord {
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
  return {
    education: splitBioEntries(byCaption.get("學歷") ?? ""),
    experience: splitBioEntries(byCaption.get("簡歷") ?? byCaption.get("經歷") ?? ""),
    address: byCaption.get("辦公地址") ?? "",
    phone: byCaption.get("聯絡電話(辦公)") ?? byCaption.get("聯絡電話") ?? "",
  };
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

// =============================================================================
// 3. 備援機制：新北市分頁總表＋高雄市人事處總表（補齊 MOI 異動空缺之區）
// =============================================================================

async function fetchFallbackForMissing(
  missingSeeds: DistrictSeed[],
): Promise<Map<string, { chiefName: string; chiefTitle: string; phone?: string; address?: string; sourceUrl: string }>> {
  const out = new Map<
    string,
    { chiefName: string; chiefTitle: string; phone?: string; address?: string; sourceUrl: string }
  >();
  if (missingSeeds.length === 0) return out;

  // 新北市分頁總表（頁 1 + 頁 2）
  const ntpcMissing = missingSeeds.filter((s) => s.citySlug === "new-taipei");
  if (ntpcMissing.length > 0) {
    const url = "https://www.ca.ntpc.gov.tw/home.jsp?id=ee25a4927801ede8";
    const pages = await Promise.all([
      fetch(url, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(12000) }).then((r) => r.text()).catch(() => ""),
      fetch(url, {
        method: "POST",
        headers: { ...BROWSER_HEADERS, "Content-Type": "application/x-www-form-urlencoded" },
        body: "intpage=2&pagesize=15",
        signal: AbortSignal.timeout(12000),
      }).then((r) => r.text()).catch(() => ""),
    ]);
    for (const raw of pages) {
      const html = decodeEntities(raw);
      for (const rm of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = [...rm[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
          stripTags(c[1]),
        );
        if (cells.length < 3) continue;
        const dMatch = cells[0].match(/([\u4e00-\u9fa5]{2,3}區)/);
        if (!dMatch) continue;
        const name = cells[2].replace(/\s+/g, "").replace(/[（(][^）)]*[）)]/g, "");
        if (/^[\u4e00-\u9fa5]{2,4}$/.test(name)) {
          out.set(`new-taipei:${dMatch[1]}`, {
            chiefName: name,
            chiefTitle: cells[1].includes("代理") ? "代理區長" : "區長",
            phone: cells[3] || undefined,
            address: cells[4] || undefined,
            sourceUrl: url,
          });
        }
      }
    }
  }

  // 高雄市人事處名錄（單區精準查詢）
  const khhMissing = missingSeeds.filter((s) => s.citySlug === "kaohsiung" && s.khhManagerId);
  await mapWithConcurrency(khhMissing, 2, async (seed) => {
    const url = `https://kpdforum.kcg.gov.tw/Manager2/Gov_Info.aspx?ID=${seed.khhManagerId}`;
    try {
      const html = decodeEntities(
        await (await fetch(url, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(15000) })).text(),
      );
      const tbl = html.match(/<table[^>]*class=['"]t01['"][^>]*>[\s\S]*?<\/table>/i)?.[0] ?? "";
      for (const rm of tbl.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = [...rm[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
          stripTags(c[1]),
        );
        if (cells.length >= 2 && /^(代理)?區長$/.test(cells[0])) {
          const name = cells[1].replace(/\s+/g, "");
          if (/^[\u4e00-\u9fa5]{2,4}$/.test(name)) {
            out.set(`kaohsiung:${seed.districtName}`, {
              chiefName: name,
              chiefTitle: cells[0].includes("代理") ? "代理區長" : "區長",
              phone: cells[2] || undefined,
              sourceUrl: url,
            });
            break;
          }
        }
      }
    } catch {
      // ignore
    }
  });

  // 臺北市備援：讀取缺少之區公所 News.aspx 正副首長列表第 1 筆
  const tpeMissing = missingSeeds.filter((s) => s.citySlug === "taipei");
  await mapWithConcurrency(tpeMissing, 4, async (seed) => {
    try {
      const homeHtml = decodeEntities(
        await (await fetch(seed.officeUrl, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(10000) })).text(),
      );
      const linkMatch = homeHtml.match(
        /<a[^>]+href=["']([^"']*News\.aspx\?n=[^"']*sms=7CAF6BD4D3E48630[^"']*)["'][^>]*>/i,
      );
      if (!linkMatch) return;
      const listUrl = new URL(linkMatch[1], seed.officeUrl).toString();
      const listHtml = decodeEntities(
        await (await fetch(listUrl, { headers: BROWSER_HEADERS, signal: AbortSignal.timeout(10000) })).text(),
      );
      const rowMatch = listHtml.match(
        /<a[^>]+href=["']([^"']*News_Content_Leader\.aspx[^"']*)["'][^>]*>([\s\S]*?)<\/a>/i,
      );
      if (!rowMatch) return;
      const name = stripTags(rowMatch[2]).replace(/\s+/g, "");
      if (/^[\u4e00-\u9fa5]{2,4}$/.test(name)) {
        out.set(`taipei:${seed.districtName}`, {
          chiefName: name,
          chiefTitle: "區長",
          sourceUrl: new URL(rowMatch[1], listUrl).toString(),
        });
      }
    } catch {
      // ignore
    }
  });

  return out;
}

// =============================================================================
// 4. 主流程
// =============================================================================

async function main() {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  console.log("🚀 開始執行 Phase 4A：六都 158 個區公所與現任區長官方資料抓取...\n");

  console.log("  [1/3] 串接內政部民政司「地方公職人員資訊專區」（KND0009 原住民區長 ＋ KND0010 區長）...");
  const [k9Html, k10Html] = await Promise.all([
    fetch(`${MOI_BASE}/LocalOfficial.aspx?n=581&TYP=KND0009&PageSize=50`, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(20000),
    }).then((r) => r.text()),
    fetch(`${MOI_BASE}/LocalOfficial.aspx?n=582&TYP=KND0010&PageSize=200`, {
      headers: BROWSER_HEADERS,
      signal: AbortSignal.timeout(20000),
    }).then((r) => r.text()),
  ]);

  const moiChiefs = [
    ...parseMoiDistrictList(k9Html, true),
    ...parseMoiDistrictList(k10Html, false),
  ];
  console.log(`    ✓ 內政部即時取得六都區長共 ${moiChiefs.length} 位`);

  const moiByKey = new Map<string, RawMoiDistrictChief>();
  for (const item of moiChiefs) {
    const key = `${item.cityName}:${item.districtName}`;
    if (!moiByKey.has(key)) moiByKey.set(key, item);
  }

  // 抓取所有 MOI 區長詳情頁（學歷、簡歷、辦公地址、聯絡電話），溫和併發＋自動重試確保高完整度
  console.log(`  [2/3] 併發抓取 ${moiByKey.size} 筆內政部官方詳情頁（學經歷與聯絡資訊）...`);
  const detailByKey = new Map<string, MoiDetailRecord>();
  const entries = [...moiByKey.entries()];
  await mapWithConcurrency(entries, 8, async ([key, item]) => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(item.detailUrl, {
          headers: BROWSER_HEADERS,
          signal: AbortSignal.timeout(15000),
        });
        if (res.ok) {
          const html = await res.text();
          detailByKey.set(key, parseMoiDetailHtml(html));
          return;
        }
      } catch {
        // retry once
      }
    }
  });
  console.log(`    ✓ 完成 ${detailByKey.size}/${moiByKey.size} 筆官方學經歷詳情`);

  // 檢查是否有 MOI 缺漏之區（如近期人事異動），啟動縣市政府備援總表補齊
  const missingSeeds = SIX_METROS_SEEDS.filter(
    (s) => !moiByKey.has(`${s.cityName}:${s.districtName}`),
  );
  if (missingSeeds.length > 0) {
    console.log(
      `  [2.5/3] 偵測到 ${missingSeeds.length} 區於內政部異動空窗，啟用六都各市政府官網備援補齊：[${missingSeeds.map((s) => `${s.cityName}${s.districtName}`).join("、")}]`,
    );
  }
  const fallbackMap = await fetchFallbackForMissing(missingSeeds);

  // 組裝標準化 158 筆六都區公所與現任區長紀錄
  const records: ScrapedDistrictRecord[] = SIX_METROS_SEEDS.map((seed) => {
    const moiKey = `${seed.cityName}:${seed.districtName}`;
    const moi = moiByKey.get(moiKey);
    const detail = detailByKey.get(moiKey);
    const fb = fallbackMap.get(`${seed.citySlug}:${seed.districtName}`);

    const chiefName = moi?.chiefName || fb?.chiefName || "";
    const chiefTitle = moi?.chiefTitle || fb?.chiefTitle || "區長";
    const address = detail?.address || fb?.address || undefined;
    const phone = detail?.phone || fb?.phone || undefined;
    const officeName = `${seed.cityName}${seed.districtName}公所`;
    const isIndigenous = Boolean(seed.isIndigenous || moi?.isIndigenous);
    const party = isIndigenous ? (moi?.party || "無黨籍") : "無黨籍";

    const noteParts = [
      isIndigenous
        ? "直轄市山地原住民區民選區長"
        : "直轄市官派區長（由市長依法任免）",
      phone ? `辦公電話：${phone}` : "",
      address ? `公所地址：${address}` : "",
    ].filter(Boolean);

    return {
      citySlug: seed.citySlug,
      cityName: seed.cityName,
      districtSlug: seed.districtSlug,
      districtName: seed.districtName,
      officeName,
      officeUrl: seed.officeUrl,
      address,
      phone,
      isIndigenous,
      chiefName,
      chiefTitle,
      party,
      education: detail?.education ?? [],
      experience: detail?.experience ?? [],
      remotePhotoUrl: moi?.remotePhotoUrl ?? "",
      officialSourceUrl: moi?.detailUrl || fb?.sourceUrl || seed.officeUrl,
      note: noteParts.join("｜"),
    };
  });

  const cacheDir = path.resolve(process.cwd(), "scripts", ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const outPath = path.join(cacheDir, "townships-metros.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        scrapedAt: new Date().toISOString(),
        phase: "phase4a-six-metros-158-districts",
        districts: records,
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("\n  [3/3] 六都 158 區抓取統計：");
  const metros: MetroCitySlug[] = [
    "taipei",
    "new-taipei",
    "taoyuan",
    "taichung",
    "tainan",
    "kaohsiung",
  ];
  let totOffices = 0;
  let totChiefs = 0;
  let totPhotos = 0;
  for (const slug of metros) {
    const rows = records.filter((r) => r.citySlug === slug);
    const named = rows.filter((r) => Boolean(r.chiefName));
    const photos = rows.filter((r) => Boolean(r.remotePhotoUrl));
    const missing = rows.filter((r) => !r.chiefName).map((r) => r.districtName);
    totOffices += rows.length;
    totChiefs += named.length;
    totPhotos += photos.length;
    console.log(
      `    - ${slug.padEnd(11)}：區公所 ${rows.length}、區長實名 ${named.length}/${rows.length}、人像 URL ${photos.length}${missing.length ? ` | 缺漏：[${missing.join("、")}]` : ""}`,
    );
  }
  console.log(
    `\n  ✅ 總計：${totOffices} 區公所、${totChiefs} 位實名區長、${totPhotos} 筆官方人像 URL -> ${outPath}`,
  );
}

main().catch((err) => {
  console.error("❌ 六都區公所抓取失敗：", err);
  process.exit(1);
});
