/*
 * The emoji a tag can wear (#3168): a hand-picked 150 in nine groups, not the
 * whole Unicode set. The owner chose the short list (2027-01-02), and it keeps
 * an emoji library out of the eager bundle.
 *
 * Each entry holds the words it is searched by. The Japanese ones follow the
 * rule of tagIconAliases.ts: written the way they are typed, kana and kanji
 * both, because matching is a plain substring with no reading conversion.
 *
 * The stored value is the emoji itself (see `isEmojiGlyph`), so an entry taken
 * out of this table still draws on the tags that already wear it.
 */

export type TagEmojiGroupId =
  | "frequent"
  | "faces"
  | "people"
  | "nature"
  | "food"
  | "activities"
  | "travel"
  | "work"
  | "symbols";

/** The emoji, its short English name, and its space-separated Japanese words. */
export type TagEmojiEntry = readonly [
  emoji: string,
  name: string,
  words: string,
];

export interface TagEmojiGroup {
  readonly id: TagEmojiGroupId;
  readonly items: readonly TagEmojiEntry[];
}

/** In the picker's order. The group headings are the host's copy, by id. */
export const TAG_EMOJI_GROUPS: readonly TagEmojiGroup[] = [
  {
    id: "frequent",
    items: [
      ["⭐", "star", "星 ほし スター お気に入り"],
      ["❤️", "red heart", "ハート 赤 好き すき 愛"],
      ["🔥", "fire", "火 ひ 炎 ほのお 熱い 急ぎ"],
      ["✅", "check mark", "チェック 完了 かんりょう 済み"],
      ["💡", "light bulb", "電球 でんきゅう アイデア ひらめき"],
      ["📌", "pushpin", "ピン 画びょう 固定 こてい"],
      ["🎯", "bullseye target", "的 まと 目標 もくひょう"],
      ["✨", "sparkles", "きらきら キラキラ 輝き"],
      ["📝", "memo", "メモ めも 書く かく ノート"],
      ["📅", "calendar", "カレンダー 予定 よてい 日付"],
      ["⚠️", "warning", "注意 ちゅうい 警告 けいこく"],
      ["❓", "question mark", "はてな 疑問 ぎもん 質問 しつもん"],
    ],
  },
  {
    id: "faces",
    items: [
      ["😀", "grinning face", "笑顔 えがお 笑う わらう"],
      ["😊", "smiling face", "にこにこ 嬉しい うれしい"],
      ["😂", "tears of joy", "大笑い おおわらい 泣き笑い"],
      ["🥰", "smiling face with hearts", "大好き だいすき ハート"],
      ["😎", "sunglasses", "サングラス かっこいい"],
      ["🤔", "thinking face", "考える かんがえる 悩む なやむ"],
      ["😴", "sleeping face", "眠い ねむい 睡眠 すいみん 寝る"],
      ["😢", "crying face", "泣く なく 悲しい かなしい"],
      ["😡", "angry face", "怒る おこる 怒り いかり"],
      ["😱", "screaming face", "驚く おどろく 叫び さけび"],
      ["🥳", "party face", "お祝い おいわい パーティー"],
      ["🤒", "sick face", "病気 びょうき 熱 ねつ 体調"],
      ["😌", "relieved face", "安心 あんしん 落ち着く おちつく"],
      ["🙏", "folded hands", "お願い おねがい 感謝 かんしゃ 祈る"],
      ["👍", "thumbs up", "いいね グッド 賛成 さんせい"],
      ["👏", "clapping hands", "拍手 はくしゅ"],
      ["💪", "flexed biceps", "筋肉 きんにく 力 ちから がんばる 筋トレ きんとれ"],
      ["👀", "eyes", "目 め 見る みる 確認 かくにん"],
      ["🧠", "brain", "脳 のう 頭 あたま 考え"],
      ["💤", "zzz sleep", "眠り ねむり 睡眠 すいみん"],
    ],
  },
  {
    id: "people",
    items: [
      ["👤", "person", "人 ひと 自分 じぶん"],
      ["👥", "people", "人々 ひとびと チーム 仲間 なかま"],
      ["👨‍👩‍👧", "family", "家族 かぞく"],
      ["👶", "baby", "赤ちゃん あかちゃん 子ども こども"],
      ["🏠", "house", "家 いえ ホーム 自宅 じたく"],
      ["🛏️", "bed", "ベッド 寝室 しんしつ 睡眠"],
      ["🛁", "bathtub", "風呂 ふろ お風呂 入浴 にゅうよく"],
      ["🧹", "broom", "掃除 そうじ ほうき"],
      ["🧺", "laundry basket", "洗濯 せんたく かご"],
      ["🛒", "shopping cart", "買い物 かいもの カート"],
      ["👕", "t-shirt", "服 ふく シャツ 洋服 ようふく"],
      ["🎁", "gift", "プレゼント 贈り物 おくりもの ギフト"],
      ["💊", "pill", "薬 くすり 服薬 ふくやく"],
      ["🩺", "stethoscope", "病院 びょういん 診察 しんさつ 健康 けんこう"],
      ["🦷", "tooth", "歯 は 歯医者 はいしゃ"],
      ["💇", "haircut", "美容院 びよういん 髪 かみ 散髪 さんぱつ"],
    ],
  },
  {
    id: "nature",
    items: [
      ["🐶", "dog", "犬 いぬ ペット"],
      ["🐱", "cat", "猫 ねこ ペット"],
      ["🐦", "bird", "鳥 とり"],
      ["🐟", "fish", "魚 さかな"],
      ["🌱", "seedling", "芽 め 植物 しょくぶつ 成長 せいちょう"],
      ["🌸", "cherry blossom", "桜 さくら 花 はな 春 はる"],
      ["🌻", "sunflower", "ひまわり 花 はな 夏 なつ"],
      ["🍁", "maple leaf", "紅葉 もみじ 秋 あき"],
      ["🌲", "evergreen tree", "木 き 森 もり"],
      ["🌍", "earth globe", "地球 ちきゅう 世界 せかい"],
      ["☀️", "sun", "太陽 たいよう 晴れ はれ"],
      ["🌙", "crescent moon", "月 つき 夜 よる"],
      ["☁️", "cloud", "雲 くも 曇り くもり"],
      ["🌧️", "rain cloud", "雨 あめ"],
      ["❄️", "snowflake", "雪 ゆき 冬 ふゆ"],
      ["🌈", "rainbow", "虹 にじ"],
      ["⚡", "lightning", "稲妻 いなずま 雷 かみなり 電気 でんき"],
      ["🌊", "ocean wave", "波 なみ 海 うみ"],
    ],
  },
  {
    id: "food",
    items: [
      ["🍚", "rice bowl", "ご飯 ごはん 米 こめ 食事 しょくじ"],
      ["🍙", "rice ball", "おにぎり"],
      ["🍜", "ramen noodles", "ラーメン らーめん 麺 めん"],
      ["🍣", "sushi", "寿司 すし"],
      ["🍱", "bento box", "弁当 べんとう"],
      ["🍞", "bread", "パン ぱん 朝食 ちょうしょく"],
      ["🥗", "green salad", "サラダ さらだ 野菜 やさい"],
      ["🍎", "red apple", "りんご 果物 くだもの"],
      ["🍰", "shortcake", "ケーキ けーき おやつ 甘い あまい"],
      ["☕", "hot coffee", "コーヒー こーひー カフェ 休憩 きゅうけい"],
      ["🍵", "green tea", "お茶 おちゃ 緑茶 りょくちゃ"],
      ["🍺", "beer mug", "ビール びーる 飲み会 のみかい"],
      ["🍷", "wine glass", "ワイン わいん"],
      ["🍳", "cooking egg", "料理 りょうり 自炊 じすい 卵 たまご"],
    ],
  },
  {
    id: "activities",
    items: [
      ["🏃", "running", "走る はしる ランニング 運動 うんどう"],
      ["🚶", "walking", "歩く あるく 散歩 さんぽ"],
      ["🧘", "yoga meditation", "ヨガ よが 瞑想 めいそう"],
      ["🏋️", "weight lifting", "筋トレ きんとれ ジム じむ"],
      ["🚴", "cycling", "自転車 じてんしゃ サイクリング"],
      ["🏊", "swimming", "水泳 すいえい プール"],
      ["⚽", "soccer ball", "サッカー さっかー"],
      ["🎾", "tennis", "テニス てにす"],
      ["🎮", "video game", "ゲーム げーむ"],
      ["🎵", "music note", "音楽 おんがく 曲 きょく"],
      ["🎸", "guitar", "ギター ぎたー"],
      ["🎨", "artist palette", "絵 え アート 美術 びじゅつ デザイン"],
      ["📷", "camera", "カメラ かめら 写真 しゃしん"],
      ["🎬", "clapper movie", "映画 えいが 動画 どうが"],
      ["📚", "books", "本 ほん 読書 どくしょ 勉強 べんきょう"],
      ["🎓", "graduation cap", "卒業 そつぎょう 学校 がっこう 学び まなび"],
      ["🏆", "trophy", "トロフィー 優勝 ゆうしょう 達成 たっせい"],
      ["🎉", "party popper", "クラッカー お祝い おいわい"],
    ],
  },
  {
    id: "travel",
    items: [
      ["✈️", "airplane", "飛行機 ひこうき 旅行 りょこう"],
      ["🚃", "train", "電車 でんしゃ 通勤 つうきん"],
      ["🚗", "car", "車 くるま ドライブ"],
      ["🚌", "bus", "バス ばす"],
      ["🚲", "bicycle", "自転車 じてんしゃ"],
      ["🗺️", "world map", "地図 ちず"],
      ["📍", "map pin", "場所 ばしょ 位置 いち ピン"],
      ["🏢", "office building", "会社 かいしゃ ビル オフィス"],
      ["🏫", "school", "学校 がっこう"],
      ["🏥", "hospital", "病院 びょういん"],
      ["🏦", "bank", "銀行 ぎんこう"],
      ["🏪", "convenience store", "コンビニ こんびに 店 みせ"],
      ["⛰️", "mountain", "山 やま 登山 とざん"],
      ["🏖️", "beach", "海 うみ ビーチ 夏休み なつやすみ"],
      ["⛺", "camping tent", "キャンプ きゃんぷ テント"],
      ["♨️", "hot springs", "温泉 おんせん"],
    ],
  },
  {
    id: "work",
    items: [
      ["💼", "briefcase", "仕事 しごと 鞄 かばん"],
      ["💻", "laptop computer", "パソコン ぱそこん PC 作業 さぎょう"],
      ["📱", "mobile phone", "スマホ すまほ 電話 でんわ"],
      ["✉️", "envelope mail", "メール めーる 手紙 てがみ"],
      ["📞", "telephone", "電話 でんわ 連絡 れんらく"],
      ["🗓️", "spiral calendar", "予定表 よていひょう カレンダー"],
      ["⏰", "alarm clock", "目覚まし めざまし 時計 とけい 締め切り しめきり"],
      ["⏳", "hourglass", "砂時計 すなどけい 待ち まち 時間 じかん"],
      ["📊", "bar chart", "グラフ ぐらふ 分析 ぶんせき"],
      ["📈", "chart increasing", "上昇 じょうしょう 成長 せいちょう"],
      ["📎", "paperclip", "クリップ くりっぷ 添付 てんぷ"],
      ["📁", "folder", "フォルダ ふぉるだ 分類 ぶんるい"],
      ["🗂️", "file dividers", "書類 しょるい 整理 せいり"],
      ["🔍", "magnifying glass", "検索 けんさく 調べる しらべる 虫眼鏡 むしめがね"],
      ["🔧", "wrench", "工具 こうぐ 修理 しゅうり 設定 せってい"],
      ["🔑", "key", "鍵 かぎ パスワード"],
      ["💰", "money bag", "お金 おかね 貯金 ちょきん"],
      ["💳", "credit card", "カード かーど 支払い しはらい"],
      ["🧾", "receipt", "レシート れしーと 領収書 りょうしゅうしょ 経費 けいひ"],
      ["🚀", "rocket", "ロケット ろけっと 開始 かいし リリース"],
    ],
  },
  {
    id: "symbols",
    items: [
      ["❗", "exclamation mark", "重要 じゅうよう びっくり 注意"],
      ["⭕", "circle", "丸 まる 正解 せいかい"],
      ["❌", "cross mark", "ばつ 中止 ちゅうし だめ"],
      ["🚫", "prohibited", "禁止 きんし"],
      ["♻️", "recycling", "リサイクル くりかえし 繰り返し"],
      ["🔁", "repeat", "繰り返し くりかえし ループ"],
      ["➕", "plus", "プラス 追加 ついか"],
      ["💬", "speech balloon", "吹き出し ふきだし 会話 かいわ コメント"],
      ["🔔", "bell", "ベル 通知 つうち お知らせ おしらせ"],
      ["🏷️", "label tag", "タグ たぐ 札 ふだ ラベル"],
      ["🔴", "red circle", "赤 あか 丸"],
      ["🟠", "orange circle", "橙 だいだい オレンジ 丸"],
      ["🟡", "yellow circle", "黄 き 丸"],
      ["🟢", "green circle", "緑 みどり 丸"],
      ["🔵", "blue circle", "青 あお 丸"],
      ["🟣", "purple circle", "紫 むらさき 丸"],
    ],
  },
];

const ENTRIES: readonly TagEmojiEntry[] = TAG_EMOJI_GROUPS.flatMap(
  (group) => group.items,
);

/** Every emoji on offer, in the picker's order. */
export const TAG_EMOJI_CHOICES: readonly string[] = ENTRIES.map(
  ([emoji]) => emoji,
);

/**
 * The emoji that match what was typed: part of the English name, part of a
 * Japanese word, or the emoji itself (from the system's emoji keyboard).
 */
export function filterTagEmoji(query: string): readonly string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return TAG_EMOJI_CHOICES;
  return ENTRIES.filter(
    ([emoji, name, words]) =>
      emoji === needle ||
      name.includes(needle) ||
      words.toLowerCase().includes(needle),
  ).map(([emoji]) => emoji);
}
