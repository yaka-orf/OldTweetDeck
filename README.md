# OldTweetDeck (fork)

[English](#english) | [日本語](#日本語)

![Screenshot](https://lune.dimden.dev/9713d947d56.png)

## English

Returns old TweetDeck. This is a personal fork of [dimdenGD/OldTweetDeck](https://github.com/dimdenGD/OldTweetDeck) that fixes open upstream issues and adds two extra column types. Changes are not sent upstream.

### What's new

- For you column: displays X's ranked home timeline ("For you") as a dedicated column, including a watchdog that refetches or reloads the column if it gets stuck at zero items.
- Topic timelines: lets you add any of 72 X topic feeds as a column using a searchable picker.
- Account picker: choose which signed-in account's feed to use when adding a For you or topic column.
- Refresh button: added to the header of For you and topic columns; it drops the cursor and refetches from the top instead of waiting for the next poll.

### Upstream updates and stability

Integrates the major upstream fixes and features through `2829d92`, while locking startup assets to the bundled local copies.

- Bundled local startup assets: startup files such as `bundle.js` are always loaded from the extension's local copies rather than overwritten from upstream, preventing initialization errors caused by version mismatches.
- X API / GraphQL updates: migrated to `api.x.com/graphql`, updated main timeline and mutation queries, moved replies to `TweetDetail` with `showMoreCursor` support, and synced polling intervals.
- Vite client challenge support: handles X's Vite client (`entry-client-*.js` and `<script type="importmap">`) and falls back to `solver.html?6` if the bundled local solver fails to initialize.
- Media and UI improvements: clipboard image paste in the composer, image limit raised from 4 to 20, mixed photo/video/GIF attachments and inline GIF playback in media grids, quote cards with media, Smart Cashtags, profile modal spinner fix, and duplicate Trending row fix.

### Upstream issues fixed in this fork

All of these were open upstream when this fork started. Each one was reproduced first, then fixed.

| Issue | What was fixed |
|---|---|
| [#537](https://github.com/dimdenGD/OldTweetDeck/issues/537) | Bundled the challenge solver with the extension so external page changes do not break it |
| [#547](https://github.com/dimdenGD/OldTweetDeck/issues/547) | Fixed cold starts dropping to the login screen by retrying signatures, extending solver init waits, and caching challenge data for 2 hours |
| [#563](https://github.com/dimdenGD/OldTweetDeck/issues/563) | Fixed broken video playback by shipping a bundled video player |
| [#545](https://github.com/dimdenGD/OldTweetDeck/issues/545) | Fixed bookmark state mixing across accounts by keying cursors and read marks per account |
| [#531](https://github.com/dimdenGD/OldTweetDeck/issues/531) | Prevented tweet ID precision loss by converting only safe integers to `Number` |
| [#530](https://github.com/dimdenGD/OldTweetDeck/issues/530) | Fixed background tabs staying stale by refetching feeds when the tab becomes visible again |
| [#549](https://github.com/dimdenGD/OldTweetDeck/issues/549) | Fixed missing notifications by reading X's current response shape |
| [#548](https://github.com/dimdenGD/OldTweetDeck/issues/548) | Fixed list member editing hanging on "Loading List members..." by reading members via GraphQL with explicit session auth |
| [#552](https://github.com/dimdenGD/OldTweetDeck/issues/552) | Restored mentions in the Home column |

Technical notes, measurements, and unverified items are documented in [docs/FORK_NOTES.md](docs/FORK_NOTES.md).

### Installation

Do not delete the extension files (the unzipped folder for Chromium, the zip for Firefox) after installing — the browser reads them from there.

#### Chromium (Chrome, Edge, Opera, Brave, etc.)

1. Download `OldTweetDeckChrome.zip` from [this fork's releases](https://github.com/yaka-orf/OldTweetDeck/releases).
2. Unzip it.
3. Open `chrome://extensions`.
4. Enable Developer mode.
5. Click "Load unpacked" and select the unzipped folder.
6. Open <https://x.com/i/tweetdeck>.

#### Firefox

Nightly or Developer Edition is recommended.

1. Download `OldTweetDeckFirefox.zip` from [this fork's releases](https://github.com/yaka-orf/OldTweetDeck/releases).
2. Open `about:config` and set `xpinstall.signatures.required` to `false`.
3. Open `about:addons`, click "Install Add-on From File...", and select the zip.
4. Open <https://x.com/i/tweetdeck>.

On Firefox Stable, load the extension from `about:debugging#/runtime/this-firefox` using "Load Temporary Add-on". It is removed when the browser closes.

#### Safari

Not supported.

### Building

```sh
npm install
npm run build
```

This generates `OldTweetDeckChrome.zip` and `OldTweetDeckFirefox.zip` under `build/`. The Firefox build drops the Chromium-only `sandbox` manifest entry.

### Notes and limits

- The For you column requests the ranked timeline from X. If X returns `403` for that account, the column stays empty; this is not an extension bug.
- Each refresh requests 40 entries. X returns roughly 28 tweets plus promoted posts and cursors, so the visible gain is smaller than requested. Because the ranked feed does not always change immediately, refreshing twice in a row can return the same tweets.
- The Likes tab and Activity column cannot be restored because their backing APIs are gone.
- Startup assets (such as `bundle.js`) are always loaded from the bundled local files rather than overwritten from upstream. Reload or reinstall the extension to pick up updates. `OTDalwaysUseLocalFiles` is no longer needed.
- If user or search columns fail to load, you have hit X's API rate limit; wait until the limit resets.

### Credits

Upstream: [dimdenGD/OldTweetDeck](https://github.com/dimdenGD/OldTweetDeck), MIT licensed (see [LICENSE](LICENSE)). This fork keeps the same license.

---

## 日本語

昔の TweetDeck を取り戻すブラウザ拡張です。本家 [dimdenGD/OldTweetDeck](https://github.com/dimdenGD/OldTweetDeck) の個人フォークです。本家に残っていた issue を修正し、2 種類の列を追加しています。変更は本家へ送っていません。

### 追加した機能

- For you 列: X のおすすめ（ranked ホームタイムライン）を単独の列として表示します。0 件のまま止まった列を自動で再取得・再読み込みする watchdog も入っています。
- トピック別タイムライン: X のトピックフィード 72 種から選んで列に追加できます。ピッカーには検索欄があります。
- アカウント選択: For you 列やトピック列を追加するときに、ログイン済みのどのアカウントのフィードを使うか選べます。
- 更新ボタン: For you 列とトピック列のヘッダに付きます。カーソルを捨てて先頭から取得し直すので、次のポーリングを待たずに更新できます。

### 本家からの取り込みと安定化

本家 `2829d92` までの主な修正と機能を取り込み、起動アセットは拡張同梱のローカル版に固定しています。

- `bundle.js` などの起動アセットは本家から自動上書きせず、常に拡張と同梱したローカル版を使います。本家とのバージョン不整合による初期化エラーを防ぎます。
- X API / GraphQL の仕様変更に合わせて、`api.x.com/graphql` への移行、主要タイムラインやミューテーションの更新、リプライの `TweetDetail` 化と `showMoreCursor` 対応、ポーリング間隔の同期を取り込んでいます。
- X の新 Vite クライアント（`entry-client-*.js` と `<script type="importmap">`）のチャレンジ解決に対応し、ローカルソルバの初期化に失敗したときは `solver.html?6` へフォールバックします。
- ツイート作成画面でのクリップボード画像貼り付け、画像上限の 4 枚から 20 枚への拡張、写真・動画・GIF の混在添付とグリッド内での GIF 再生、メディア付き引用カード、Smart Cashtags、プロフィールモーダルのスピナー固着修正、トレンド列の重複行蓄積修正を取り込んでいます。

### フォークで修正した本家 issue

いずれもこのフォークを始めた時点で本家に未解決だったものです。再現したうえで修正しています。

| issue | 内容 |
|---|---|
| [#537](https://github.com/dimdenGD/OldTweetDeck/issues/537) | チャレンジソルバを拡張に同梱し、外部読み込みの失敗を避けました |
| [#547](https://github.com/dimdenGD/OldTweetDeck/issues/547) | コールドスタートでログイン画面へ落ちる問題を直しました。署名を再試行し、ソルバの初期化待ちを延ばし、チャレンジデータを 2 時間キャッシュします |
| [#563](https://github.com/dimdenGD/OldTweetDeck/issues/563) | 動画が再生されない問題を直しました。同梱したプレイヤーで再生します |
| [#545](https://github.com/dimdenGD/OldTweetDeck/issues/545) | ブックマーク列を複数アカウントで使うと状態が混ざる問題を直しました。カーソルと既読をアカウントごとに分けています |
| [#531](https://github.com/dimdenGD/OldTweetDeck/issues/531) | ツイート ID が桁落ちする問題を直しました。安全な整数だけを `Number` にします |
| [#530](https://github.com/dimdenGD/OldTweetDeck/issues/530) | バックグラウンドタブが古い表示のままになる問題を直しました。タブを再表示したときに各フィードを取り直します |
| [#549](https://github.com/dimdenGD/OldTweetDeck/issues/549) | 通知が表示されない問題を直しました。現在の応答形式を読み取ります |
| [#548](https://github.com/dimdenGD/OldTweetDeck/issues/548) | リストのメンバー編集が「Loading List members...」で止まる問題を直しました。GraphQL でメンバーを読み、セッションの認証方式を明示します |
| [#552](https://github.com/dimdenGD/OldTweetDeck/issues/552) | メンションがホーム列に出ない問題を直しました。ホーム列に戻して表示します |

計測した内容や未検証の項目は [docs/FORK_NOTES.md](docs/FORK_NOTES.md) にまとめています。

### インストール

インストールしたあと、拡張のファイル（Chromium は展開したフォルダ、Firefox は zip）を削除しないでください。ブラウザがそこから読み込んでいます。

#### Chromium（Chrome, Edge, Opera, Brave など）

1. [このフォークのリリースページ](https://github.com/yaka-orf/OldTweetDeck/releases) から `OldTweetDeckChrome.zip` をダウンロードします。
2. zip を展開します。
3. `chrome://extensions` を開きます。
4. デベロッパーモードを有効にします。
5. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダを選びます。
6. <https://x.com/i/tweetdeck> を開きます。

#### Firefox

Nightly または Developer Edition をおすすめします。

1. [このフォークのリリースページ](https://github.com/yaka-orf/OldTweetDeck/releases) から `OldTweetDeckFirefox.zip` をダウンロードします。
2. `about:config` を開き、`xpinstall.signatures.required` を `false` にします。
3. `about:addons` を開き、「ファイルからアドオンをインストール...」で zip を選びます。
4. <https://x.com/i/tweetdeck> を開きます。

Firefox Stable では `about:debugging#/runtime/this-firefox` の「一時的なアドオンを読み込む」で読み込んでください。この方法で入れたものはブラウザを閉じると消えます。

#### Safari

対応していません。

### ビルド

```sh
npm install
npm run build
```

`build/` に `OldTweetDeckChrome.zip` と `OldTweetDeckFirefox.zip` が出力されます。Firefox 版では、MV3 が対応しない Chromium 固有の `sandbox` エントリを除外します。

### 注意点と制限

- For you 列は ranked タイムラインを X に要求します。その列のアカウントで X が `403` を返すと、列は空のままです。拡張側の不具合ではありません。
- 更新 1 回で 40 件のエントリを要求します。X が返すのはツイートが約 28 件で、残りはプロモとカーソルが埋めるため、見える増え幅は要求数より小さくなります。ranked フィードはその場で変わらないこともあり、続けて押しても同じツイートが見えることがあります。
- いいねタブとアクティビティ列は復元できません。背後にあった API がなくなっています。
- 起動アセット（`bundle.js` など）は常に拡張と同梱したローカル版を使います。本家からの自動上書きは行いません。更新を反映するときは、拡張を入れ直すか再読み込みしてください。`OTDalwaysUseLocalFiles` の設定は不要です。
- ユーザー列や検索列が読み込まれないときは、API 制限に達しています。制限が解除されると戻ります。

### クレジット

本家 [dimdenGD/OldTweetDeck](https://github.com/dimdenGD/OldTweetDeck) は MIT ライセンスです（[LICENSE](LICENSE) を参照）。このフォークも同じライセンスを保っています。
