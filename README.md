# FIRM.

従業員を雇い、ユニットを編成し、仕入れから製造、販売までを組み立てるブラウザ経営シミュレーションゲーム。

**会社に固定の業種はない。** どのユニットに何を任せるかで事業が決まる。たとえば、他社の家電を仕入れて売る店から始め、開発と生産を社内に取り込めば、同じ店で自社ブランドの家電を販売できる。

## 起動方法

Node.js 22.12 以降で `npm ci`、`npm run dev` の順に実行し、表示されたURLを開く。テストは `npm test`、配信用ビルドは `npm run build`。GitHub Pages の配信元を GitHub Actions に設定すると、main への push 時に [配信ワークフロー](.github/workflows/pages.yml) がテスト後に dist をアップロードし、別の deploy ジョブで成果物の検索可能状態を最大90秒確認して公開する。deploy のみ失敗した場合は失敗ジョブだけを再実行する（buildを再実行して成果物を重複させない）。

## ゲームの遊び方

[プレイガイド・機能仕様](docs/GAME_GUIDE.md) に、創業、ユニット編成、製品の開発・生産、調達と営業、財務・株式、人事、世界とセーブの仕様をまとめています。

- [最初の1週間](docs/GAME_GUIDE.md#初めての1週間)
- [サプライチェーン](docs/GAME_GUIDE.md#サプライチェーン)
- [世界の規模と市場](docs/GAME_GUIDE.md#世界の規模と市場)
- [財務諸表と資金繰り](docs/GAME_GUIDE.md#財務諸表と資金繰り)
- [株式市場と投資](docs/GAME_GUIDE.md#株式市場と投資)
- [セーブ](docs/GAME_GUIDE.md#セーブ)

## 開発情報

React / TypeScript（strict）/ Vite / Supabase。ゲームの計算は `src/engine/`、画面は `src/features/`、永続化は `src/storage/`、検証は `tests/`。

- [AGENTS.md](AGENTS.md)：開発ルール（Codexの入口）
- [実装索引](docs/CODE_MAP.md)：機能と実装・テストの対応表
- [テストガイド](docs/TESTING.md)：短期・重点・完全検証とログ
- [デザインシステム](docs/DESIGN_SYSTEM.md)：UI変更時
- [DBマイグレーション](docs/DB_MIGRATIONS.md)：DB・認証・RLS変更時
- [検証記録](docs/benchmarks/README.md)：過去の比較計測
