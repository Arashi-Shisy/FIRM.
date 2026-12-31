# 実装索引（Codex 作業の入口）

変更対象の行を選び、示したファイル・関数とテストを起点に調べる。必要になった依存先だけ開く。これはナビゲーションであり、別の仕様書ではない。既存のコード・テストを正とし、現行仕様はリンク先の関連節を参照する。表のファイル名は `src/engine/`、`src/features/`、`tests/` 内の相対名（その他はパスを記載）。

| 改修対象 | エンジン・入口 | UI | 主なテスト | 仕様 |
|---|---|---|---|---|
| 世界生成・規模・命名 | `catalog.ts` world、`generation.ts`、`industries.ts`、`economy.ts` initialize、`naming.ts`、`namingDictionary.ts`、`personNaming.ts`、`personNameDictionary.ts` | `World.tsx` | `game.test.js`、`naming.test.js`、`person-naming.test.js`、`world.sim.js` | [自律経済](WORLD_SIMULATION.md) |
| 週送り・NPC経営 | `week.ts` advance、`business.ts` operate、`management.ts` decide、`workforce.ts` quarterly、`startups.ts` | `World.tsx`、`CompanyLink`（Connections.tsx） | `management.test.js`、`workforce.test.js`、`world.sim.js` | [会社モデル](COMPANY_MODEL.md)、[自律経済](WORLD_SIMULATION.md) |
| ユニット・組織・人事 | `commands.ts` apply/assign、`careers.ts`、`economy.ts` leadership、`executives.ts` | `Management.tsx`、`Units.tsx`、`Personnel.tsx` | `enterprise.test.js`、`executives.test.js`、`personnel-grade.test.js` | [人事・組織](GAME_GUIDE.md#人事組織) |
| 採用（中途・新卒・引き抜き） | `recruitment.ts` recruitingRound、`careers.ts`、`workforce.ts` | `Recruitment.tsx`、`Personnel.tsx` | `recruitment.test.js`、`workforce.test.js`、`labor.sim.js` | [採用活動](GAME_GUIDE.md#採用活動) |
| 開発・技術・製品沿革 | `design.ts`、`operations.ts` execute、`commands.ts`、`lifecycle.ts` | `Management.tsx`、`ProductDetails.tsx`、`ProductLife.tsx` | `development-scale.test.js`、`lifecycle.test.js`、`investment.test.js` | [製品ライフサイクル](PRODUCT_LIFECYCLE.md) |
| 生産・設備・内外製 | `planning.ts` productionPlan、`facilities.ts`、`operations.ts`、`sourcing.ts` | `Supply.tsx`、`SupplyConnections.tsx`、`Management.tsx`、`TradeAssets.tsx` | `sourcing.test.js`、`trade-assets.test.js`、`facility-maintenance.test.js`、`balance.test.js` | [内製・外部調達](GAME_GUIDE.md#内製外部調達と契約) |
| 調達・営業・契約 | `portfolio.ts` lines/tradeViews、`allocation.ts` allocateOrders、`business.ts` order/tradeRound、`contracts.ts` contractRound、`partners.ts` offers、`exchange.ts` negotiate、`planning.ts` | `Supply.tsx`、`SupplyConnections.tsx`、`Management.tsx`、`TradeAssets.tsx` | `trade-network.test.js`（複数品目・配分・安全在庫）、`trade-report-ui.test.js`（品目別実績・報告）、`markets.test.js`（初期品揃え）、`supply.browser.js`、`trade-assets.test.js`、`strategies.sim.js` | [取引設計](TRADE_BALANCE.md) |
| 小売・需給・価格 | `exchange.ts` clearMarkets/materialFlows、`business.ts`、`publicity.ts`、`indexes.ts` | `ProductMarkets.tsx`、`Supply.tsx` | `markets.test.js`、`trade-network.test.js`、`world.sim.js` | [市場・素材需給](WORLD_SIMULATION.md) |
| 広報・広告・IR | `publicity.ts`、`activitySpending.ts`、`management.ts` | `Investments.tsx`、`Management.tsx` | `investment.test.js`、`investment.sim.js` | [プレイガイド](GAME_GUIDE.md#初めての1週間) |
| 財務・銀行・資金計画 | `accounting.ts` cashPlan/closeBook、`operatingForecast.ts`、`planning.ts`、`commands.ts` | `Financials.tsx`、`Screens.tsx` | `finance.test.js`、`cash-plan.test.js`、`company.test.js` | [財務](GAME_GUIDE.md#財務諸表と資金繰り) |
| 株式・上場・資本政策 | `stocks.ts` initializeStocks/listing処理/capitalDecisions/matchStocks、`stockPricing.ts`、`economy.ts` listing、`startups.ts` | `Stocks.tsx`、`World.tsx` | `stocks.test.js`、`stock-pricing.test.js`、`enterprise.test.js`、`stocks.browser.js`、`stock-prices.sim.js` | [株式市場](STOCK_MARKET.md)、[プレイガイド](GAME_GUIDE.md#株式市場と投資) |
| ニュース・凪の助言 | `news.ts`、各機能の共通計算 | `briefing.ts`、`advice.ts`、`Office.tsx`、`Guide.tsx`、`News.tsx` | `news.test.js`、`office.test.js`、`desk.browser.js` | [UI](UI_IMPLEMENTATION.md) |
| 長期履歴・期間表示 | `history.ts`、`accounting.ts`、`exchange.ts`、`publicity.ts`、`lifecycle.ts`、`stocks.ts` | `src/components/Periods.tsx`、`Overview.tsx`、`Financials.tsx`、`World.tsx`、`ProductMarkets.tsx`、`ProductLife.tsx`、`Stocks.tsx`、`Investments.tsx` | `history.test.js`、`history-ranges.test.js`、`history-ui.test.js`、`markets.test.js` | [長期履歴](GAME_GUIDE.md#長期履歴の表示) |
| セーブ・旧データ・再現性 | `commands.ts` restore、`week.ts`、`src/storage/cloud.ts`、`src/storage/local.ts`、`src/storage/slots.ts`、`src/workers/simulation.ts` | `Cloud.tsx`、`src/main.tsx` | `game.test.js`、`history.test.js`、`history-ranges.test.js`、`slots.browser.js`、`world.sim.js` | [セーブ](GAME_GUIDE.md#セーブ) |
| UI・画面遷移・表示 | `src/main.tsx`、`src/components/`、`src/styles/` | `Screens.tsx`、`display.ts`、`src/components/Comparison.tsx`、`src/components/ItemSelect.tsx`、`OfferComparison.tsx` | `display.test.js`、`comparison-ui.test.js`、`category-ui.test.js`、`layout-ui.test.js`、`org-compact-ui.test.js`、各ブラウザテスト | [デザインシステム](DESIGN_SYSTEM.md)、[UI](UI_IMPLEMENTATION.md) |
| DB・公開 | `supabase/migrations/`、`src/storage/cloud.ts`、`.github/workflows/pages.yml`、`vite.config.ts` | `Cloud.tsx` | `db.test.js`、`slots.browser.js` | [DB手順](DB_MIGRATIONS.md) |

横断ルールは [AGENTS.md](../AGENTS.md)。コマンド・検証段階は [テストガイド](TESTING.md)。過去の測定値が必要な場合だけ [検証記録](benchmarks/README.md) を読む。対象ファイルやテストが増減したら該当する行だけ更新する。
