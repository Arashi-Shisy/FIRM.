# テストの実行ガイド

Node.js 22.12 以降。依存導入は初回・lockfile更新時の `npm ci`。成功済みの同一変更を繰り返し検証しない。ただし最終変更後に影響範囲を再確認する。実行できなかった項目は報告し、不合格を合格にしない。

## 実装中

```powershell
npm test -- tests/stocks.test.js tests/stock-pricing.test.js
npm run test:world -- --mode=smoke
npm run test:strategies -- --mode=smoke
```

グループ経営の直接操作、任免、売却、連結消去、設立・吸収、同週CF、株式数・貸借整合、保存再現は `node --import tsx --test tests/group-execution.test.js` で検証する。

調達・営業の複数品目、契約と顧客配分、安全在庫は `node --import tsx --test tests/trade-network.test.js tests/trade-assets.test.js tests/markets.test.js` で検証する。割当画面の追加・解除・再表示は `tests/supply.browser.js`、長期の取引継続・管理枠不足は world の `network`、在庫回転は strategies の `turnover` に記録する。

専用設備の重点確認は `node --import tsx --test tests/facility-lines.test.js`、操作確認は `npm run test:browser:lines`（BUILT=1で公開相当パス）を使う。

業績予想の重点確認には `node --import tsx --test tests/stock-outlook.test.js tests/guidance.test.js` を使う。

個別テストは実際の変更先に合わせて選択する。[実装索引](CODE_MAP.md) を参照。world の短期は20・500社、seed42、各13週の週次監査と500社の保存復元。strategies の短期は20社、seed42、品目5、13週で4戦略を固定・拡大従来・拡大併用の12条件で確認する。短期検証は長期の市場数・成長・黒字の判定を行わない。

重点検証の例：

```powershell
npm run test:world -- --mode=focused --companies=500 --seed=42 --weeks=52
npm run test:strategies -- --mode=focused --companies=20 --seed=7 --market=6 --weeks=52
npm run test:strategies -- --mode=focused --companies=500 --seed=42 --market=18 --weeks=52
```

- `--mode=focused` のみ規模・シード・期間を指定可能。world は20・300・500社、期間1〜260週。strategies は20社の品目5/6または500社の品目18/128、期間1〜52週。500社のstrategiesは専業メーカーの実市場条件のみ。指定なしはworld=500社・seed42・52週、strategies=20社・seed42・品目5・52週。
- 指定した条件でも週次の整合性・当該シナリオの実行を検証する。ただし全市場・全戦略を対象とする合格判定は行わない。`scoped-passed` はその条件の成功のみを示す。
- 完全検証は引数不要（従来と同じ）。条件を狭める引数との混用は禁止。

市場の需給・売上固定化を調べる診断（合否判定ではない）：

```powershell
npm run test:market-demand -- --companies=500 --weeks=52 --seeds=42,7,2026
```

初期製造能力の分布、初期・最終週と52週ごとの店頭実績、初期企業の存続数、需要/売上の変動係数、供給・販売率、生成時間を `test-results/market-demand.json` に出力する。

## 変更完了時

```powershell
npm test
npm run build
```

コード変更時は全ユニットテストと型検査・ビルドを必須にする。文書のみならリンクと差分の確認。画面や操作の変更は該当ブラウザテストも実行する。

| コマンド | 主な対象 |
|---|---|
| `npm run test:browser:supply` | 創業、開発・取引・割当、主要経営画面 |
| `npm run test:browser:stocks` | IPO・株式・資本政策 |
| `npm run test:browser:group` | 直接経営への切替、グループ財務、資本関係図、グループ企業/出資一覧、組織再編案（部分選択・残存案・吸収統合・モバイル）、企業分析への遷移、製品ミニグラフの領域内表示 |
| `npm run test:browser:slots` | クラウドセーブ、競合・復元、端末切替。転送待ちの計算は transfer-timeout.test.js |
| `npm run test:browser:desk` | 社長室、専門画面への直接切替、表示状態の維持、秘書の助言・個別ダイアログ |
| `npm run test:browser:viewport` | 市場情報・財務銀行・企業IPOのタブ、画面内の高さと内部スクロール、1180×750・1366×900・390×844 |
| `npm run test:browser:lines` | 専用生産ラインの割当・大型化・共用復帰 |
| `npm run test:browser:org` | 部署の目標保存・能力配分・週次実績・会社照合、委任設定・除外・承認履歴とPC/スマホ |
| `npm run test:browser:launch` | 発売準備・予約・発表・予定変更・手動発売・ニュース・版別在庫・スマホ表示 |
| `npm run test:browser:planning` | 計画室の曲線図・仮人員/設備・案比較/保存・週送り停止・PC/スマホ |
| `npm run test:browser:profit` | 製品採算一覧・期間・詳細、旧セーブ、他社情報非公開、PC/スマホ |
| `npm run test:browser:brief` | 独立商品企画書、公開市場・3シナリオ、企画保存、従来計画と分離、PC/スマホ |
| `npm run test:browser` | 各ブラウザ統合テストすべて |
| `npm run test:scale` | 500社・モバイル相当での計算と保存の性能 |

共有UI・操作基盤・セーブの変更は全ブラウザテスト。WindowsではEdge、その他ではPlaywright Chromiumが必要。ビルド配信の検証では対応するブラウザスクリプトに `BUILT=1` を指定（PowerShellでは `$env:BUILT="1"`）。

## 組織経営

- `node --import tsx --test tests/org-management.test.js tests/delegation.test.js` で管理会計・委任権限・失効・復元・NPC編成を確認する。
- `node --import tsx tests/org-balance.sim.js` で500社・seed42の創業後52週を計測。現場人員・組織数・収益・販売市場・欠員・処理時間を同条件で比較する。性能計測時は他の検証と同時に実行しない。
- 公開相当の画面確認はビルド後に PowerShell で `$env:BUILT="1"`、`npm run test:browser`。500社の保存と性能は別途 `npm run test:scale`。

## 大型改修の完全検証

```powershell
npm run test:world
npm run test:strategies
```

- world：20・300社を各104週、500社を260週、seed42/7/2026、計9条件（1,404週）。全週の従来監査、500社の創業・倒産・参入・撤退・設備・規模・経営方針の発生、最終販売市場数75以上（全3シード）、seed42での圧縮復元後の再現性を維持する。復元後の翌週は全銘柄の公表履歴・価格・持株も厳密比較する。各条件の `stocks` に期間中の約定件数、IPO件数、最終売買可能銘柄数、株価（円）の最小・10%・中央値・90%・最大を記録する。
- strategies：20社・全3シード・2品目・4戦略、固定、拡大従来、拡大併用、52週（計72条件）と500社・seed42・2品目の自然市場で週16個の販売目標を持つ専業メーカー52週（計2条件）。従来通り各戦略に黒字かつ存続の条件が存在し、500社では各品目の実契約納入・週販16個到達・黒字・存続を必須とする。相手の実需に合わせた対案を受諾し、固定16個契約の成立・納入（fixed16ContractMet）と旧来の候補数（fixedTargetCandidates）は別途記録する。取引相手の設定値を強制しない。独立した `tests/large-contract.test.js`（npm testに含む）で、実需・資金・担当者の揃う既存市場の単一営業ユニットが正規の商談を経て週16個契約を成立させ、13週208個を全量履行し、在庫・掛金・貸借を照合する。倒産後は従来通り試行を終了する。
- 世界・NPC・会計・生産・取引・株式など共通の経済挙動を変える場合は関連する完全検証を最終版で行う。追加の採用・開発・株価性能検証は対応する `tests/labor.sim.js`、`tests/investment.sim.js`、`tests/stock-prices.sim.js` も必要に応じて `node --import tsx <path>` で実行する。既存の合格基準を変更せず、原因を分析する。

## ログと比較

world / strategies は通常、条件別または戦略別の要約と完了ステータスだけを表示する。各試行の詳細値と失敗診断は無視対象の `test-results/<suite>-<mode>.json` に保存する（同じ名前は上書き）。必要に応じて次のように指定：

```powershell
npm run test:world -- --verbose --output=test-results/baseline-world.json
npm run test:world -- --output=test-results/after-world.json
```

`--verbose` は詳細JSONも標準出力へ表示。比較には同じ規模・シード・期間・環境を使う。詳細ファイルは該当する条件や失敗箇所だけ確認する。失敗時は非ゼロ終了し、失敗情報と保存済みの結果を残す。途中終了・失敗の場合は `passed` として扱わない。`npm test` とビルドのログは必要な診断を隠さない。

公開ワークフローの既存 `npm test` / `npm run build` はそのまま。長期の比較結果を保存する場合は [検証記録](benchmarks/README.md) へ、コミットと条件を明記する。
