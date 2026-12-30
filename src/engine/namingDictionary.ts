// Display-name vocabulary only. No economic values or saved IDs belong here.
const words = (value: string) => value.trim().split(/\s+/);
export type NameStyle = "kana" | "latin" | "kanji";

export const companyRoots: Record<NameStyle, string[]> = {
  kana: words(`
    ミナセ サワノ アオセ キリハラ シラミネ ハマセ モリカワ タカミネ フジセ ミハル アサギ ソウマ キタハラ ツキノ ハルノ ナルセ コトハラ セトノ シオミ カヤノ ミズキ ユキセ ホシノ トキワ シノバ アマノセ カゼミネ アキツ サカミネ スギセ ヒナモリ キハラ ナツメ ミヤセ カスミノ
    セルノ ルヴェナ オルヴィア メルシア リノア ノルヴァ アルヴェン ヴェルノ ソレナ カルネア レヴィオ エルシア ルミノ ミレア フェルナ アステラ ネルビア オーリス セリオナ ヴァレノ ラフィア リーヴェ モルビア アルセノ テレア ヴェリア ナヴィス エリノ アルミラ サヴェン コルヴィ ルシェル レノヴァ オルセノ リュネア メリノア ファレル セノヴィア アルディア フィルノ ルネヴィア アヴェノ ヴァリオ ミルセア ラネーヴェ ロヴィナ オルディア カルヴィオ セルヴィン ヴェルシア
    リーヴァ アルフィナ セレンティ リヴェル ノメア エルヴァン オルネア ミレノ カルセラ リュヴェル フィオラ ネリヴァ ヴェリナ ソルフィ エルミナ サリノア オルシェ ミレヴァ ヴィレナ カルネス アルメル ノリアス セリファ ルセノ ラヴェリア レミアス フィネリ ロメラ テルヴィ ノルセナ アリヴェ ロメヴィア
    リーフ ブリーズ リッジ ハーバー クレスト フォレスト フィールド ウェーブ スカイ ブルーム オービット コンパス アーク ストリーム パレット グリッド スフィア ピーク リンク ルート ノース ソイル ポート トレイル
  `),
  latin: words(`
    MINASE KIRIHARA SAWANO AOSE SHIRAMINE HAMASE MIHARU ASAGI KAYANO KAZEMINE SHINOBA AKITSU MIZUSE HINAMORI KOTAHARA TAKAMINE
    VELNORA ORVIA SELNO LUVENA NOLVA ALVEN VELNO SOLENA KARNEA LEVIO ELSIA LUMINO MIREA FELNA ASTERA NELVIA SERIONA VALENO RAVIA RIVE MORVIA ARSENO TERREA VELIA NAVIS ELINO ALMIRA SAVEN KORVI LUCEL ORSENO LUNEA MERINOA FAREL SENOVIA ALDIA FILNO AVENO VARIO MILSEA ROVINA ORDIA CALVIO SELVIN VELSIA
    RIVEL NOMEA ELVAN MIRENO CALSERA LUVELL NERIVA SOLFI ELMINA SARINOA ORCHE MIREVA VILENA CARNES ALMER NORIAS SERIFA LUSENO LAVERIA REMIAS FINERI ROMERA TELVI NOLSENA ARIVE ROMEVIA
  `),
  kanji: words("青瀬 白嶺 翠浜 桐峰 朝凪 瑞葉 光瀬 晴野 若森 深川 白岬 星浦 清泉 春丘 桜谷 秋津 鳴波 月杜 蒼原 風里 旭浜 高瀬 水森 雨宮"),
};

export const compounds: Record<NameStyle, [string[], string[]]> = {
  kana: [
    words("ノル ルナ アル ヴェル オル ソル ミラ セル リノ レイ アステ ネオ エル カル フィオ セラ ラヴィ ノヴァ リーヴ サヴェ"),
    words("テック グリッド フィールド リーフ リンク ウェーブ クレスト ワークス ライン ネクサス フォージ ビスタ オービット ベース ハーバー スフィア ブルーム ポート"),
  ],
  latin: [
    words("Nor Luna Al Vel Or Sol Mira Sel Lino Rei Aste Neo El Cal Fio Sera Ravia Nova Rive Save"),
    words("Tech Grid Field Leaf Link Wave Crest Works Line Nexus Forge Vista Orbit Base Harbor Sphere Bloom Port"),
  ],
  kanji: [
    words("青 白 翠 桐 朝 新 北 東 西 南 春 秋 瑞 光 晴 旭 鳴 風 高 清 深 若 星 蒼"),
    words("葉 瀬 嶺 峰 浜 野 川 丘 森 原 岬 浦 谷 里 凪 洋 波 景 泉 山 港 杜 月 羽"),
  ],
};

// kana companies may use mixed kana/kanji suffixes. Latin companies use
// Latin suffixes, and kanji companies stay kanji (ignoring spaces/numbers).
export const companySuffixes: Record<string, [string[], string[], string[]]> = {
  鋼材: [words("鋼業 金属 製鋼 合金"), words("Metals Steel Alloy"), words("鋼業 金属 製鋼 合金")],
  化学素材: [words("化学 化成 マテリアル ケミカル"), words("Chemicals Materials Chemical"), words("化学 化成 素材")],
  繊維素材: [words("繊維 紡績 テキスタイル 生地"), words("Textiles Fibre Materials"), words("繊維 紡績 生地")],
  素材: [words("素材 資源 マテリアル 資材"), words("Materials Resources Supply"), words("素材 資源 資材")],
  部品: [words("精機 精工 製作所 電装 デバイス メカニクス"), words("Precision Devices Components Works"), words("精機 精工 製作所 部品")],
  情報機器: [words("電子 電機 技研 テクノロジーズ システムズ"), words("Electronics Systems Technologies Devices"), words("電子 電機 技研")],
  家電: [words("電機 電器 ホーム エレクトロニクス"), words("Electric Home Appliances"), words("電機 電器 家電")],
  アパレル: [words("アパレル ウェア スタイル 繊維"), words("Apparel Wear Studio Textile"), words("繊維 衣料 服飾")],
  化学: [words("化学 化成 コスメ ラボ ケミカル"), words("Chemicals Cosmetics Labs Care"), words("化学 化成 化粧品")],
  自動車: [words("自動車 モータース モビリティ"), words("Motors Mobility Automotive"), words("自動車 車両")],
  卸売: [words("商事 通商 物産 商会 トレーディング"), words("Trading Supply Partners"), words("商事 通商 物産 商会")],
  小売: [words("マート ストア ショップ リテール"), words("Mart Store Retail Market"), words("商店 百貨 小売")],
  その他: [words("産業 工業 インダストリーズ グループ"), words("Industries Works Group"), words("産業 工業 事業")],
};

export const surnames = words("水嶋 白石 桐谷 青柳 小森 高瀬 森下 神崎 藤崎 橘 佐伯 小宮 井川 新田 早川 大西 篠田 杉浦 岩瀬 朝倉 相沢 藤森 西野 北沢 三枝 野沢 高村 榊原 河合 原田 島田");

export const productSeries: Record<string, Record<NameStyle, string[]>> = {
  情報機器: {
    kana: words("アステル ルミナ ノヴェル ヴェリオ セリオ エルナ ミラージュ リノ オルヴィス レイヴァ セルナ リヴィオ テルノ ミレアス オーヴィア リュミオ ヴェルテ セリオン ノアシス アリオ"),
    latin: words("Aster Vela Lume Novera Riven Orbis Elvio Serio Varen Aerion Celvo Novis"),
    kanji: words("星影 蒼光 白耀 翠星 光波 静点 晴明 銀河"),
  },
  家電: {
    kana: words("エアリス メロウ ノルエア クリアノ ルミエ フローヴァ ソラミ ハレノ コモラ ピュアナ リルモ クレヴィ エリノ ソフレア ミナリ セルフィ ヴィータ ノルミン アルウィン"),
    latin: words("Airis Mellow Purevia Airven Claro Lumera Sola Flovia Haven Rellia"),
    kanji: words("凪風 澄空 陽音 風音 白露 清流 春光 澄水"),
  },
  アパレル: {
    kana: words("ルネ オルヴァ ノリア テラ リーフィ ミレーヌ ラヴィア エルヴィ フィオネ サリエ ソルメ アレーヴ ミルヴィ ラネア レヴィア ノルネ ルヴィエ メルノ レノア"),
    latin: words("Ciel ORVA LUNET Nolia Terra Ravia Elvie Vion Lure Sera Montel"),
    kanji: words("風衣 月葉 野紡 彩葉 蒼衣 清織 紬音 春織"),
  },
  化学: {
    kana: words("サラリィ ミルナ クリアラ ハナリ ソフティア リーフル ハレル ナチュリア フルリア シルナ ミレイユ リノティ ルシア ピュリア セレナ フィノラ カルミア ソラネ"),
    latin: words("Lunea Silva Purelle Serenia AquaVea Floriel Nuvia Melvia Solina"),
    kanji: words("澄花 白露 清香 花澄 瑞水 風華 雪肌 清葉"),
  },
  自動車: {
    kana: words("アルヴェナ ヴェリス ネリオ ソルヴァ ローヴェル ミレン アルヴィオ カエルム セリオス ノルヴィス ラヴィオ エルヴェル ルネス ミラヴァ カルヴェン ラディア ノーヴァ テルヴィス"),
    latin: words("ARVENA VELIS NERIO SOLVA ROVEL CAEL MIREN ALVIO RAVION NOLVES SERIOS"),
    kanji: words("颯波 天駆 蒼迅 風駆 迅星 翠翔 暁駆 白翼"),
  },
};

// Small descriptive vocabulary for format diversity; the category itself stays
// in Item.category, so display names may use concise brand/model names.
export const productDescriptors: Record<string, [string[], string[], string[]]> = {
  情報機器: [words("エア ネオ プラス プロ フィット"), words("Air Neo Pro Core Edge"), words("新型 高性能 軽量")],
  家電: [words("エア クリーン コンフォート スリム"), words("Air Clean Home Slim"), words("静音 省力 快適")],
  アパレル: [words("フィールド シティ デイリー クラシック"), words("Field City Daily Classic"), words("日常 軽装 新作")],
  化学: [words("ピュア フレッシュ ソフト ナチュラル"), words("Pure Fresh Soft Natural"), words("清涼 保湿 濃縮")],
  自動車: [words("ツアー スポーツ シティ クロス"), words("Tour Sport City Cross"), words("快走 都市 軽快")],
};

export const latinCategories: Record<string, string> = {
  スマートフォン: "Phone", タブレット: "Pad", ノートPC: "Note", デスクトップPC: "Desk",
  TV: "Vision", 冷蔵庫: "Cool", 洗濯機: "Wash", 掃除機: "Clean", エアコン: "Air",
  イヤホン: "Buds", ヘッドホン: "Audio", カメラ: "Cam", モニター: "View",
  スマートウォッチ: "Watch", スピーカー: "Sound", 外付けSSD: "Drive",
  ジャケット: "Jacket", コート: "Coat", アウター: "Outer", トップス: "Top",
  ボトムス: "Pants", 靴: "Shoes", 革靴: "Dress", 財布: "Wallet", ブーツ: "Boots",
  リュック: "Pack", トートバッグ: "Tote", 手袋: "Gloves", マフラー: "Scarf",
  ハンドソープ: "Hand Wash", シャンプー: "Shampoo", 化粧水: "Lotion", 香水: "Mist",
  洗濯洗剤: "Laundry", 食器用洗剤: "Dish", クリーム: "Cream", コスメ: "Beauty",
  コンパクトカー: "Compact", SUV: "Cross", セダン: "Tour", 電気自動車: "E",
  スポーツカー: "Sport", スーパーカー: "GT", ミニバン: "Van",
};
