# OldTweetDeck（フォーク）

昔の TweetDeck を取り戻すブラウザ拡張です。本家 [dimdenGD/OldTweetDeck](https://github.com/dimdenGD/OldTweetDeck) の個人フォークです。本家に残っていた issue を修正し、2 種類の列を追加しています。変更は本家へ送っていません。

![スクリーンショット](https://lune.dimden.dev/9713d947d56.png)

英語の説明は [README.md](../README.md) にあります。

## 追加した機能

- For you 列: X のおすすめ（ranked ホームタイムライン）を単独の列として表示します。0 件のまま止まった列を自動で再取得・再読み込みする watchdog も入っています。
- トピック別タイムライン: X のトピックフィード 72 種から選んで列に追加できます。ピッカーには検索欄があります。
- アカウント選択: For you 列やトピック列を追加するときに、ログイン済みのどのアカウントのフィードを使うか選べます。
- 更新ボタン: For you 列とトピック列のヘッダに付きます。カーソルを捨てて先頭から取得し直すので、次のポーリングを待たずに更新できます。

## 本家からの取り込みと安定化

本家 `2829d92` までの主な修正と機能を取り込み、起動アセットは拡張同梱のローカル版に固定しています。

- `bundle.js` などの起動アセットは本家から自動上書きせず、常に拡張と同梱したローカル版を使います。本家とのバージョン不整合による初期化エラーを防ぎます。
- X API / GraphQL の仕様変更に合わせて、`api.x.com/graphql` への移行、主要タイムラインやミューテーションの更新、リプライの `TweetDetail` 化と `showMoreCursor` 対応、ポーリング間隔の同期を取り込んでいます。
- X の新 Vite クライアント（`entry-client-*.js` と `<script type="importmap">`）のチャレンジ解決に対応し、ローカルソルバの初期化に失敗したときは `solver.html?6` へフォールバックします。
- ツイート作成画面でのクリップボード画像貼り付け、画像上限の 4 枚から 20 枚への拡張、写真・動画・GIF の混在添付とグリッド内での GIF 再生、メディア付き引用カード、Smart Cashtags、プロフィールモーダルのスピナー固着修正、トレンド列の重複行蓄積修正を取り込んでいます。

## フォークで修正した本家 issue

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

計測した内容や未検証の項目は [FORK_NOTES.md](FORK_NOTES.md) にまとめています。

## インストール

インストールしたあと、拡張のファイル（Chromium は展開したフォルダ、Firefox は zip）を削除しないでください。ブラウザがそこから読み込んでいます。

### Chromium（Chrome, Edge, Opera, Brave など）

1. [このフォークのリリースページ](https://github.com/yaka-orf/OldTweetDeck/releases) から `OldTweetDeckChrome.zip` をダウンロードします。
2. zip を展開します。
3. `chrome://extensions` を開きます。
4. デベロッパーモードを有効にします。
5. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダを選びます。
6. <https://x.com/i/tweetdeck> を開きます。

### Firefox

Nightly または Developer Edition をおすすめします。

1. [このフォークのリリースページ](https://github.com/yaka-orf/OldTweetDeck/releases) から `OldTweetDeckFirefox.zip` をダウンロードします。
2. `about:config` を開き、`xpinstall.signatures.required` を `false` にします。
3. `about:addons` を開き、「ファイルからアドオンをインストール...」で zip を選びます。
4. <https://x.com/i/tweetdeck> を開きます。

Firefox Stable では `about:debugging#/runtime/this-firefox` の「一時的なアドオンを読み込む」で読み込んでください。この方法で入れたものはブラウザを閉じると消えます。

### Safari

対応していません。

## ビルド

```sh
npm install
npm run build
```

`build/` に `OldTweetDeckChrome.zip` と `OldTweetDeckFirefox.zip` が出力されます。Firefox 版では、MV3 が対応しない Chromium 固有の `sandbox` エントリを除外します。

## 注意点と制限

- For you 列は ranked タイムラインを X に要求します。その列のアカウントで X が `403` を返すと、列は空のままです。拡張側の不具合ではありません。
- 更新 1 回で 40 件のエントリを要求します。X が返すのはツイートが約 28 件で、残りはプロモとカーソルが埋めるため、見える増え幅は要求数より小さくなります。ranked フィードはその場で変わらないこともあり、続けて押しても同じツイートが見えることがあります。
- いいねタブとアクティビティ列は復元できません。背後にあった API がなくなっています。
- 起動アセット（`bundle.js` など）は常に拡張と同梱したローカル版を使います。本家からの自動上書きは行いません。更新を反映するときは、拡張を入れ直すか再読み込みしてください。`OTDalwaysUseLocalFiles` の設定は不要です。
- ユーザー列や検索列が読み込まれないときは、API 制限に達しています。制限が解除されると戻ります。

## クレジット

本家 [dimdenGD/OldTweetDeck](https://github.com/dimdenGD/OldTweetDeck) は MIT ライセンスです（[LICENSE](../LICENSE) を参照）。このフォークも同じライセンスを保っています。
