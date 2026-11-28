export interface TaiwanCityOption {
  slug: string;
  cityNodeId: string;
  govNodeId: string;
  councilNodeId: string;
  name: string;
  tier: "直轄市" | "縣" | "市";
  region: "六都" | "北部" | "中部" | "南部" | "東部" | "離島";
}

export const TW_22_CITY_OPTIONS: TaiwanCityOption[] = [
  // 六都
  { slug: "taipei", cityNodeId: "local-city-taipei", govNodeId: "local-gov-taipei", councilNodeId: "local-council-taipei", name: "臺北市", tier: "直轄市", region: "六都" },
  { slug: "new-taipei", cityNodeId: "local-city-new-taipei", govNodeId: "local-gov-new-taipei", councilNodeId: "local-council-new-taipei", name: "新北市", tier: "直轄市", region: "六都" },
  { slug: "taoyuan", cityNodeId: "local-city-taoyuan", govNodeId: "local-gov-taoyuan", councilNodeId: "local-council-taoyuan", name: "桃園市", tier: "直轄市", region: "六都" },
  { slug: "taichung", cityNodeId: "local-city-taichung", govNodeId: "local-gov-taichung", councilNodeId: "local-council-taichung", name: "臺中市", tier: "直轄市", region: "六都" },
  { slug: "tainan", cityNodeId: "local-city-tainan", govNodeId: "local-gov-tainan", councilNodeId: "local-council-tainan", name: "臺南市", tier: "直轄市", region: "六都" },
  { slug: "kaohsiung", cityNodeId: "local-city-kaohsiung", govNodeId: "local-gov-kaohsiung", councilNodeId: "local-council-kaohsiung", name: "高雄市", tier: "直轄市", region: "六都" },
  // 北部
  { slug: "keelung", cityNodeId: "local-city-keelung", govNodeId: "local-gov-keelung", councilNodeId: "local-council-keelung", name: "基隆市", tier: "市", region: "北部" },
  { slug: "hsinchu-city", cityNodeId: "local-city-hsinchu-city", govNodeId: "local-gov-hsinchu-city", councilNodeId: "local-council-hsinchu-city", name: "新竹市", tier: "市", region: "北部" },
  { slug: "hsinchu-county", cityNodeId: "local-city-hsinchu-county", govNodeId: "local-gov-hsinchu-county", councilNodeId: "local-council-hsinchu-county", name: "新竹縣", tier: "縣", region: "北部" },
  { slug: "yilan", cityNodeId: "local-city-yilan", govNodeId: "local-gov-yilan", councilNodeId: "local-council-yilan", name: "宜蘭縣", tier: "縣", region: "北部" },
  // 中部
  { slug: "miaoli", cityNodeId: "local-city-miaoli", govNodeId: "local-gov-miaoli", councilNodeId: "local-council-miaoli", name: "苗栗縣", tier: "縣", region: "中部" },
  { slug: "changhua", cityNodeId: "local-city-changhua", govNodeId: "local-gov-changhua", councilNodeId: "local-council-changhua", name: "彰化縣", tier: "縣", region: "中部" },
  { slug: "nantou", cityNodeId: "local-city-nantou", govNodeId: "local-gov-nantou", councilNodeId: "local-council-nantou", name: "南投縣", tier: "縣", region: "中部" },
  { slug: "yunlin", cityNodeId: "local-city-yunlin", govNodeId: "local-gov-yunlin", councilNodeId: "local-council-yunlin", name: "雲林縣", tier: "縣", region: "中部" },
  // 南部
  { slug: "chiayi-city", cityNodeId: "local-city-chiayi-city", govNodeId: "local-gov-chiayi-city", councilNodeId: "local-council-chiayi-city", name: "嘉義市", tier: "市", region: "南部" },
  { slug: "chiayi-county", cityNodeId: "local-city-chiayi-county", govNodeId: "local-gov-chiayi-county", councilNodeId: "local-council-chiayi-county", name: "嘉義縣", tier: "縣", region: "南部" },
  { slug: "pingtung", cityNodeId: "local-city-pingtung", govNodeId: "local-gov-pingtung", councilNodeId: "local-council-pingtung", name: "屏東縣", tier: "縣", region: "南部" },
  // 東部
  { slug: "hualien", cityNodeId: "local-city-hualien", govNodeId: "local-gov-hualien", councilNodeId: "local-council-hualien", name: "花蓮縣", tier: "縣", region: "東部" },
  { slug: "taitung", cityNodeId: "local-city-taitung", govNodeId: "local-gov-taitung", councilNodeId: "local-council-taitung", name: "臺東縣", tier: "縣", region: "東部" },
  // 離島
  { slug: "penghu", cityNodeId: "local-city-penghu", govNodeId: "local-gov-penghu", councilNodeId: "local-council-penghu", name: "澎湖縣", tier: "縣", region: "離島" },
  { slug: "kinmen", cityNodeId: "local-city-kinmen", govNodeId: "local-gov-kinmen", councilNodeId: "local-council-kinmen", name: "金門縣", tier: "縣", region: "離島" },
  { slug: "lienchiang", cityNodeId: "local-city-lienchiang", govNodeId: "local-gov-lienchiang", councilNodeId: "local-council-lienchiang", name: "連江縣", tier: "縣", region: "離島" },
];

export const TW_CITY_REGIONS: Array<TaiwanCityOption["region"]> = [
  "六都",
  "北部",
  "中部",
  "南部",
  "東部",
  "離島",
];
