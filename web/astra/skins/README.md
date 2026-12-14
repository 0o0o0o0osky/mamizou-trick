# `mamizou-trick` 开放皮肤包接口规范 (Skin Pack Guide)

任何人都可以无需修改源码，直接通过在 `web/astra/skins/<你的皮肤ID>/` 下放置一个文件夹来创建和分享全新主题皮肤（例如东方同人、像素风、赛博酒馆风等）。本地服务启动及刷新页面时会自动扫描并加载所有皮肤包。

## 1. 目录结构

```text
web/astra/skins/<skin-id>/
├── skin.json          # 必填：皮肤清单与文案/配色配置
├── emblem.png         # 兼容资源，左上角固定使用狸子与树叶品牌图标
├── backdrop.png       # 可选：主舞台背景插画 (建议 16:9，如 1600×900 PNG/WebP)
├── vortex.png         # 可选：旋转氛围层贴图 (建议 512×512 或 1024×1024 中心透明环形 PNG)
├── cup-full.png       # 可选：未饮/有酒的酒杯精灵图 (建议 280×360 透明 PNG)
├── cup-empty.png      # 可选：已饮空酒杯精灵图 (建议 280×360 透明 PNG)
├── bottle.png         # 可选：待机状态吧台中央酒瓶/酒壶 (建议 280×420 透明 PNG)
├── coins.png          # 可选：硬币/货币图标 (建议 128×128 透明 PNG)
├── candles.png        # 可选：生命值图标（如原版「蜡烛」、东方风 `zanki.png`「残机」）
└── cards/             # 可选：单张酒诡卡牌图标覆盖 (建议 128×128 透明 PNG)
    ├── INSPECT.png
    ├── DEVIL_BLESSING.png
    ├── DOUBLE_DRINK.png
    ├── BELL_OF_CONFUSION.png
    ├── COOL_OFF.png
    ├── STIMULANT.png
    ├── DEMON_LIVER.png
    ├── BAD_DRUNK.png
    ├── BREAK_CUP.png
    ├── HEAVEN_HELL.png
    ├── RESET_SHOT.png
    ├── ICE_PICK.png
    └── VOMIT_KISS.png
```

> **渐进覆盖机制**：所有图片均为可选！未提供某张 PNG 时，前端会自动回退至内置高对比度手绘版画矢量图，方便创作者只替换部分元素（如仅替换酒杯、背景和残机图标）。若 `cards/` 目录下存在以 `CardId` 命名的 `.png` / `.webp` 文件，服务端也会自动挂载，无需逐一手写进 `skin.json`。

## 2. `skin.json` 字段说明

```json
{
  "schemaVersion": 1,
  "id": "my-custom-skin",
  "name": "🍶 自定义皮肤名",
  "author": "YourName",
  "description": "皮肤简介",
  "baseTheme": "geidontei",
  "particles": "leaves",
  "locales": {
    "zh-CN": { "oracleLabel": "读心", "coins": "小判" },
    "en-US": { "oracleLabel": "Mind Read", "coins": "Koban" }
  },
  "labels": {
    "playerCode": "YOU",
    "playerName": "酒客",
    "goddessCode": "HOST",
    "goddessName": "亭主",
    "coins": "小判",
    "candles": "残机",
    "overDrunk": "+10 酩酊"
  },
  "spells": {
    "PUSH_WIN": "策略流派 1 副标题/符卡名",
    "SHOWTIME": "策略流派 2 副标题/符卡名",
    "FARM_COINS": "策略流派 3 副标题/符卡名",
    "ACHIEVEMENT": "策略流派 4 副标题/符卡名",
    "QUIT_TO_TITLE": "撤退警报副标题",
    "ORACLE": "天眼开关提示"
  },
  "cardSpells": {
    "INSPECT": "想起「テリブルスーヴニール」"
  },
  "cardNames": {
    "INSPECT": "可选：自定义卡牌显示名"
  },
  "themeVars": {
    "--paper": "#fff3d9",
    "--gold": "#ffdb7e",
    "--accent": "#ff994e",
    "--hot": "#f76831",
    "--felt": "#8b411d"
  },
  "assets": {
    "emblem": "emblem.png",
    "backdrop": "backdrop.png",
    "vortex": null,
    "cupFull": "cup-full.png",
    "cupEmpty": "cup-empty.png",
    "bottle": "bottle.png",
    "coins": "coins.png",
    "candles": "zanki.png",
    "cards": {}
  }
}
```

- `baseTheme`: `"hell-bar"`（暗黑粉红底板）或 `"geidontei"`（暖木和风底板），决定底层配色默认值。
- `particles`: `"vortex"`（旋转漩涡贴图）、`"leaves"`（飘落枫叶/银杏/火星粒子）或 `"none"`。
- `locales` 按语言覆盖 `../locales/` 中的同名文案，优先级高于旧版 `copy` 和 `labels`。未指定的字段沿用原值。
- `labels`: 可自由重命名「蜡烛 → 残机」「硬币 → 小判」「女神 → 亭主」等界面与沙盘文案。
- `themeVars`: 支持覆盖 `styles.css` `:root` 中的任意 CSS 变量。

## 3. 前端运行时 JS 插件接口 (`window.MamizouSkinAPI`)

除静态文件夹外，外部脚本也可在控制台或扩展脚本中动态注册与切换皮肤：

```js
window.MamizouSkinAPI.listSkins()
window.MamizouSkinAPI.registerSkin({
  schemaVersion: 1,
  id: 'night-sparrow',
  name: '🎵 夜雀酒馆',
  baseTheme: 'geidontei',
  labels: { candles: '残机', coins: '钱' },
  themeVars: { '--accent': '#f07c9b' }
})
window.MamizouSkinAPI.applySkin('night-sparrow')
```

## 4. 制作透明 PNG

在仓库根目录运行以下命令。输入支持 8 位 RGB 和 RGBA PNG，输出为 RGBA PNG。请把原稿和输出文件分开保存。

```powershell
node scripts/cut_skin_pngs.ts --mode white-border --in raw/cup.png --out web/astra/skins/my-custom-skin/cup-full.png --trim --max-size 512
node scripts/cut_skin_pngs.ts --mode white-border --in raw/life.png --out web/astra/skins/my-custom-skin/zanki.png --trim --max-size 256
node scripts/cut_skin_pngs.ts --mode black-vortex --in raw/ring.png --out web/astra/skins/my-custom-skin/vortex.png --max-size 768
node scripts/cut_skin_pngs.ts --mode backdrop --in raw/scene.png --out web/astra/skins/my-custom-skin/backdrop.png --max-width 1600
```

- `white-border` 从画布边缘去掉相连的白底。深色轮廓内至少 40 像素的连通白底也会去除，保留细小或带渐变的高光。`--trim` 会裁去空白并留约 6% 的边距。
- `black-vortex` 适合黑底正方形原稿。中心和外沿会渐变到透明，默认最长边为 768 像素。
- `backdrop` 保持原图比例，默认最大宽度为 1600 像素，输出不透明。请使用已铺好底色的原稿。

清单的 `id` 要与文件夹名一致，可使用英文字母、数字、短横线和下划线。素材路径相对于该文件夹。刷新后可在 `/api/skins` 检查各素材地址，`null` 表示使用内置图形。

## 鲵呑亭的符卡与效果

可选的 `spells` 配置策略和系统提示。可选的 `cardSpells` 用动作或卡牌 ID 指定推荐效果行的符卡名，优先于撤退的 `spells.QUIT_TO_TITLE`。未配置时效果行只显示效果。鲵呑亭另有内置映射兜底。

下表前五项属于 `spells`，其余属于 `cardSpells`。显示名沿用皮肤设定，可能简写。对应关系取自符卡意象，数值和规则均指酒诡。两张醒酒牌共用冰符，可从上限变化区分。

| ID | 皮肤显示名 | 与酒诡机制的对应 |
| --- | --- | --- |
| `PUSH_WIN` | 変化「二ッ岩家の裁き」 | 用裁决比喻权衡各条路线的胜率，优先取胜 |
| `SHOWTIME` | 変化「百鬼妖界の門」 | 百鬼齐出对应叠加倍率，争取 +10 酩酊击杀 |
| `FARM_COINS` | 変化「分福熱湯風呂」 | 分福茶釜寓意招财，攒到 999 小判就收手 |
| `QUIT_TO_TITLE` | 「佐渡の二ッ岩」 | 返回佐渡对应带着当前小判退回标题 |
| `ORACLE` | 「神社のお釈迦様」 | 佛眼看穿暗杯，直接读取真实度数 |
| `DRINK` | 酔符「鬼縛りの術」 | 举盏饮酒，按杯中度数和状态调整醉意 |
| `INSPECT` | 想起「テリブルスーヴニール」 | 读心对应揭示暗杯度数，升级可额外揭示一杯 |
| `DEVIL_BLESSING` | 鬼神「ミッシングパープルパワー」 | 巨大化对应放大酒力度数，最高 99 |
| `DOUBLE_DRINK` | 「三歩必殺」 | 三步对应三杯，自己连饮两杯，第三杯留给亭主 |
| `BELL_OF_CONFUSION` | 月眼「月兎遠隔催眠術」 | 束缚亭主的选择，命中后令其连饮指定两杯 |
| `COOL_OFF` | 氷符「アイシクルフォール」 | 急冻醒酒，降低醉意并损失上限 |
| `ICE_PICK` | 氷符「アイシクルフォール」 | 冰锥醒酒，降低 10 点醉意，保留上限 |
| `BREAK_CUP` | 神槍「スピア・ザ・グングニル」 | 破坏酒杯，跳过本回合 |
| `HEAVEN_HELL` | 審判「ラストジャッジメント」 | 二选一的裁决让杯中变为天堂 -3 或地狱 +9 |
| `STIMULANT` | 秘薬「仙香玉兎」 | 服药后按本轮饮酒次数获得恶魔之肝 |
| `DEMON_LIVER` | 生薬「国士無双の薬」 | 秘药护肝，两回合内按等级减少正醉意摄入 |
| `BAD_DRUNK` / `DEAD_DRUNK` | 狂夢「風狂の夢（ドリームワールド）」 | 醉意缠身，按等级增加正醉意摄入 |
| `RESET_SHOT` | 七変化「狸の化け学校」 | 变化术对应重洗剩余手牌并清空查验线索 |
| `VOMIT_KISS` | 毒符「メランコリックポイズン」 | 毒吻对应触发呕吐之吻计数 |
