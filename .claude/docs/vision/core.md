# Core Vision

> CLAUDE.md §1-5 の詳細版。Core Identity / Target User / Value Propositions / Non-Goals / Platform Strategy。

> ⚠️ **失効中の章あり（2026-05-14 時点）** — 本ファイルは Tauri 2 + Cloudflare D1 + SQLite SSOT 前提で書かれている。`refactor/web-first-v2` 移行で以下は **既に反転済み**：
>
> - §1 Elevator pitch の「Tauri アプリ / SQLite ローカル SSOT / オフライン完全動作」 → **Electron + Web + Supabase / 常時オンライン前提**（移行の途中まではスマホ用のアプリの殻も持っていた。殻は #2760 で消した）
> - §1 意図的に外した「Web UI」 → **Web URL も配布対象**
> - §3 V2「オフライン完全動作」 → **オンライン前提**（編集中バナーで圏外通知）。2026-10-21 に一部オフライン対応へ再転換したが（D-20261021-main-1）、2026-11-16 に圏外の読み書きを消すと決め、#2762 で消した（[圏外の読み書きを消す決定](../../decisions/2026-11-16-remove-offline-read-write.md)）。いまは再読み込みを速くする一覧の保存だけが残る
> - §4 NG-2「Web UI 提供しない」 → **撤回**
> - §4 NG-5「モバイル単独起動サポートしない」 → **撤回**（当時はスマホ用のアプリの殻で Mobile 単独も配布した。殻は #2760 で消し、今はスマホから公開 Web URL をブラウザで開く — CLAUDE.md §2）
> - §5 Platform Strategy「Tauri 2.0」「Cloudflare Workers + D1」 → **新スタックへ全置換予定**
>
> **2026-07-08 追記の反転点**:
>
> - §1 / §3 V1 の「アプリ内ターミナル（portable-pty）」 → **2026-07-05 に機能ごと退役決定**（MCP Server は存続・Claude Code の常設起動導線は再設計中）
> - §5 Provider セット差分の「CalendarTags」 → **DU-F で全プラットフォーム撤去済み**、「WikiTag」 → **Mobile でも有効化済み**（ホストごとに省く Provider は、スマホ用のアプリの殻とともに #2760 で無くなった — CLAUDE.md §2）
>
> **2026-08-30 追記の反転点**:
>
> - §2 Target User「作者本人（N=1）」の単独利用前提 → **限定人数（無料枠の安全圏 10〜20 人）への配布 + サインアップ開放へ転換**（2026-08-29 ユーザー裁定 = D-20260829-main-1。主ユーザーは作者のまま、ユーザー間のデータ分離は RLS owner-only。§1「チームコラボレーションを外す」は共有機能の話なので有効なまま）→ **2026-10-22 に SUPERSEDE**（下の 2026-10-22 追記を参照）
>
> **2026-10-22 追記の反転点**:
>
> - §2 Target User → **作者本人だけが使う個人の道具に戻しました**（2026-10-22 ユーザー裁定 = D-20261022-main-1）。他人への配布とサインアップの開放はしません。リポジトリは参考のために公開したままで、ライセンスは All rights reserved です。上の 2026-08-30 の転換（D-20260829-main-1）はこの裁定で SUPERSEDE されたので、§2 の「作者本人（N=1）」は再び現行の方針と一致します
>
> 現行 SSOT は [`.claude/2026-05-04-cross-platform-migration.md`](../../2026-05-04-cross-platform-migration.md)。本ファイルは移行 Phase 5 完了時に全面改訂する。それまでは SSOT を優先参照すること。

---

## 1. Core Identity

> ⚠️ **§1 反転点**: Elevator pitch の「Tauri / SQLite ローカル SSOT / オフライン完全動作」記述は冒頭警告のとおり既に反転済み。新スタック向け Identity は Phase 5 で再定義。

### 1-line definition

**「AI と会話しながら生活を設計・記録・運用するパーソナル OS」**

### Elevator pitch

カレンダー中心の AI 連携ワークスペース。タスク・スケジュール・メモ・知識・家計などを一つのデスクトップアプリに集約し、アプリ内ターミナルから Claude Code が MCP Server 経由で全データを自然言語で操作する。SQLite ローカル SSOT + Cloud Sync で Desktop ↔ iOS 間を同期しつつ、オフラインでも完全動作する。（当時。現行 = Electron + Web + Supabase — 正本 = 移行 SSOT）

### 意図的に外したもの

- **チームコラボレーション**: 個人利用前提。共有・コメント・権限管理は持たない
- **Web UI**: Desktop / iOS のネイティブクライアントのみ提供（撤回済み — 公開 Web URL も配布対象 = D-20260807-main-1）
- **特定用途特化アプリ**: 家計簿専用 / レシピ管理専用などのスペシャライズドアプリではない。Notion 的な汎用 DB で表現する
- **Claude API への現金の支払い**: Claude Code（サブスクリプション）を MCP 経由で使う方式と、プランに付く毎月の API クレジットの範囲の Claude API で、現金の追加の支出 $0 を維持（2026-12-02 に改めた = [付与クレジットの範囲で Claude API を使う決定](../../decisions/2026-12-02-use-granted-api-credits-in-app.md)。それまでは「Claude API 直接課金」を丸ごと外していた）

---

## 2. Target User

### Primary user

**作者本人（N=1）— 平日は macOS、週末は iOS、Claude Code を日常的に使う開発者**

### Key characteristics

- 自分の生活データ（タスク / スケジュール / メモ / 学習記録 / 家計）を一つの SQLite に集約したい
- 自然言語（Claude Code）でデータ操作することに慣れている、ターミナルを日常的に使う
- Notion / Obsidian / Apple Reminders / Google Calendar のいずれも単独では満足できない（複数併用の手間が課題）
- 集中作業時に環境音 + ポモドーロタイマーを使う没入型ワークフロー（2026-11 #2717 で Work 画面ごと外した。使い方の記録として残す）
- 開発者 = 必要なら自分で機能追加できる、ドキュメンテーション・規約への許容度が高い

### Non-users

- 複数人で共有するチーム / 組織
- 紙ベースの記録を好む人
- Web ブラウザでのみアプリを使いたい人
- 「設定不要・即使える」を重視する一般ユーザー（本アプリは設計に意図と知識を要する）

---

## 3. Core Value Propositions

> ⚠️ **§3 V2 反転点**: 「オフライン完全動作」は新スタックでは「オンライン前提（編集中バナーで圏外通知）」に変更済。2026-10-21 の一部オフライン対応は、2026-11-16 の決定で消した（[圏外の読み書きを消す決定](../../decisions/2026-11-16-remove-offline-read-write.md)・冒頭の注記を参照）。V1 / V3 の方向性は維持。

### V1: AI が自然言語で全データを操作できる（追加コスト $0）

- **根拠**: MCP Server（ツール一覧はコードが正）+ Claude Code Max サブスクのラッピング方式（要旨 = coding-principles §7）。2026-12-02 から、アプリの中から呼ぶ経路は、付与クレジットの範囲の Claude API を使う（[付与クレジットの範囲で Claude API を使う決定](../../decisions/2026-12-02-use-granted-api-credits-in-app.md)）。旧根拠のアプリ内ターミナル（portable-pty）は 2026-07-05 退役決定
- **比較**: Notion AI は UI 経由のみで内製 AI、Obsidian の AI プラグインは外部 API キー必須、Apple Reminders には AI なし

### V2: ローカル SQLite が SSOT — オフライン完全動作 + マルチデバイス同期

- **根拠**: rusqlite (WAL) + Tauri 2.0 + Cloud Sync（Cloudflare Workers + D1, 設計中）（当時。現行 = Electron + Web + Supabase — 正本 = 移行 SSOT）
- **比較**: Notion はクラウド必須でオフライン制限、Obsidian は同期が Sync プラン（有料）か自前運用、Apple Reminders は Apple エコシステム外と連携困難

### V3: Notion 的汎用 DB + 特化機能の両立

- **根拠**: Todos / Schedule / Notes / Memo は特化テーブル（CRUD 高速、ドメイン制約あり）、家計簿・読書記録・習慣トラッカーなどは汎用 Database で表現
- **比較**: Notion は全部汎用 DB（タスク特化機能が弱い、リマインダー・タイマー・ルーチンが二級市民）、Apple Reminders / TickTick は特化のみで汎用 DB なし

---

## 4. Non-Goals

> ⚠️ **§4 反転点**: NG-2 (Web UI 提供しない) / NG-5 (モバイル単独起動サポートしない) は移行で撤回済。NG-1 / NG-3 / NG-6 は維持。NG-4 は 2026-12-02 に範囲を狭めた。

- **NG-1: マルチテナント / チームコラボ機能は持たない**（個人利用前提、共有・権限・コメントなし）
- **NG-2: Web UI は提供しない**（Desktop / iOS のネイティブのみ。閲覧も含めて）（撤回済み — 公開 Web URL も配布対象 = D-20260807-main-1）
- **NG-3: 特定用途特化アプリの直接実装はしない**（家計簿専用 UI / レシピ専用 UI などは作らず、汎用 Database で実現）
- **NG-4: Claude API に現金は払わない**（支払い方法の登録・自動チャージ・クレジットの購入はしない。プランに付く毎月の API クレジットの範囲では Claude API を使う。2026-12-02 に改めた = [付与クレジットの範囲で Claude API を使う決定](../../decisions/2026-12-02-use-granted-api-credits-in-app.md)。それまでは ~~Claude API 直接課金は使わない~~ で、「将来例外検討は留保」としていた）
- **NG-5: モバイル単独起動（Desktop なし）はサポートしない**（Desktop が primary creation device、iOS は consumption + quick capture）
- **NG-6: 既存サービスのフル機能代替は目指さない**（Google Calendar の予定編集など、外部サービスは参照中心 / 片方向同期から）

---

## 5. Platform Strategy

> ⚠️ **§5 反転点**: 本章記載の Tauri 2.0 / Cloudflare Workers + D1 は新スタック (Electron + Web + Supabase) に全置換予定。Phase 5 完了時に本章を全面改訂する。並立期間中の実体は [移行 SSOT](../../2026-05-04-cross-platform-migration.md) を正本とする。

### 役割定義

- **Desktop (macOS / Windows / Linux — Tauri 2.0)**: Primary creation device。すべての機能が揃う。コーディング、AI 対話、深い思考作業（当時。現行 = Electron — 正本 = 移行 SSOT）
- **Mobile (iOS — Tauri 2.0)**: Consumption + Quick capture。外出時の参照・スケジュール確認・メモ追加（当時。現行 = スマホのブラウザで公開 Web URL を開く。スマホ用のアプリの殻は #2760 で消した — 正本 = CLAUDE.md §2）
- **Cloud (Cloudflare Workers + D1)**: Desktop ↔ iOS 間の SQLite テーブル双方向同期のみ。Web UI / 認証 UI は提供しない（当時。現行 = Supabase + Web 配信は Cloudflare Workers — 正本 = 移行 SSOT）

### Provider セット差分（詳細）

> ⚠️ この列挙は旧構成。撤去済み Provider（ScreenLock / FileExplorer / CalendarTags 等）を含む — 現行の正 = CLAUDE.md §2 + `web/src/AppProviders.tsx`

- **デスクトップ Provider**（外→内）: ErrorBoundary → Theme → Toast → UndoRedo → ScreenLock → TodoTree → Calendar → Template → Memo → Note → FileExplorer → Routine → ScheduleItems → CalendarTags → Timer → Audio → WikiTag → ShortcutConfig
- **モバイル Provider**（外→内）: ErrorBoundary → Theme → Toast → UndoRedo → TodoTree → Calendar → Template → Memo → Note → Routine → ScheduleItems → Timer

当時モバイルで省いていた Provider: ScreenLock, FileExplorer, CalendarTags, Audio, WikiTag, ShortcutConfig（スマホ用のアプリの殻は #2760 で消した。今はブラウザと Desktop が同じ鎖を組み、ホストごとに省く Provider は無い — CLAUDE.md §2）

画面ごとの機能差分は [`mobile-scope.md`](../requirements/mobile-scope.md) を参照（CLAUDE.md §2）。
