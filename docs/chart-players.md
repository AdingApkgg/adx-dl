# iNote 下载格式和播放器

详情页的 Simai、MA2、JSON 和 Sonolus 共用每 64 首一组的谱面分片。站点按现有流程导出到 GitHub Pages。选择难度和生成下载文件的工作在浏览器里完成。

## 下载卡片

| 谱面格式 | 下载文件 | 难度选择 |
| --- | --- | --- |
| Simai | 单个原文件或 `.adx`、`.zip`、`.tar.gz` | 只勾谱面即可下载 `maidata.txt` |
| MA2 | `.ma2`、`.zip` | 单选直接下载，多选自动打包 |
| iNote JSON | `.inote.json`、`.zip` | 单选直接下载，多选自动打包 |
| Sonolus / Minimai | `.level.gz`、`.scp` | 单难度，收藏包需要本机 Full 模板和媒体 |

Simai 可分别勾选谱面、音频、封面和视频，默认不选视频。只选一个文件时直接保存原文件，选多个才显示打包格式。单独保存 `maidata.txt` 时保留原始标题、定数和来源，若只选部分难度则只去掉未选难度的字段。仅下载媒体时不读取谱面分片。要导入播放器，请至少选择谱面和音频。

MA2 和 iNote JSON 多选时每个难度一个文件。只勾一个难度会直接保存对应谱面，两个及以上才生成 ZIP。

设置自动保存在当前浏览器中。多选难度按槽位匹配，全选时随曲目包含所有难度。若已选难度在当前曲目中都不存在，需重新选择才能打包。Simai、MA2 和 iNote JSON 共用难度勾选，Sonolus 单独记忆所选难度。模板和媒体文件不会写入偏好设置。

## MajdataPlay

在 Simai 选项中下载原有的 `.adx` 或 `.zip`，用 MajdataPlay 的本地导入功能打开。包里包含 `maidata.txt`、`track.mp3`，以及可用的封面和用户选择的视频。单独下载 Simai TXT 时要自备对应音频。

[MajdataPlay 2.1.5 的归档读取器](https://github.com/TeamMajdata/MajdataPlay/blob/d2189b0ee67413db09ff0cf4e451f984aed538d6/Assets/Scripts/Misc/Import/ChartImporter.cs#L214-L242)识别两种扩展名，支持「曲目/文件」和「合集/曲目/文件」两种结构。[曲目识别](https://github.com/TeamMajdata/MajdataPlay/blob/d2189b0ee67413db09ff0cf4e451f984aed538d6/Assets/Scripts/Misc/Import/ChartImporter.cs#L350-L377)要求谱面和音轨位于同一目录。`.tar.gz` 不属于这里的导入格式。该功能是本地导入，导入后不会自动更新。

### 在线谱面源的静态兼容性

[原版客户端的列表](https://github.com/TeamMajdata/MajdataPlay/blob/d2189b0ee67413db09ff0cf4e451f984aed538d6/Assets/Plugins/MajdataPlay/Net/Models/MajnetSongDetail.cs)没有媒体直链字段。[同步曲库](https://github.com/TeamMajdata/MajdataPlay/blob/d2189b0ee67413db09ff0cf4e451f984aed538d6/Assets/Scripts/Misc/Base/SongStorage.cs#L1664-L1691)会尝试 [批量 POST](https://github.com/TeamMajdata/MajdataPlay/blob/d2189b0ee67413db09ff0cf4e451f984aed538d6/Assets/Scripts/Misc/Net/Online.MaiChart.cs#L86-L155)。拿不到详情时，客户端仍可[按源地址请求单曲文件](https://github.com/TeamMajdata/MajdataPlay/blob/d2189b0ee67413db09ff0cf4e451f984aed538d6/Assets/Scripts/Misc/Base/DataFormats/OnlineSongDetail.cs#L593-L647)。源站可以不实现 POST，无法靠静态文件让客户端停止发送请求。

构建时可以从现有分片还原每首歌的 Simai，生成静态曲目列表和单曲 `chart` 文件。音频、封面和视频继续使用现有外链，需要让客户端请求的 `track`、`image`、`video` 收到真正的 HTTP 跳转。[官方 SDK 会跟随 307](https://github.com/TeamMajdata/MajdataNet.Client/blob/1b1a7eece9f1cecc0e10a462741465260f1c486d/src/MajdataNet.Client/FilesApi.cs#L190-L247)。仅在 GitHub Pages 放置 HTML 跳转页无法满足播放器的文件请求。

离线验证使用了模拟的 HTTP 跳转和合成媒体，未部署规则或在播放器里实机试播。当前站点没有发布订阅入口。

## iNote JSON v1

每个 `.inote.json` 对应一个难度，网页按需生成。[公开 Schema](../apps/web/public/schemas/inote-v1.schema.json) 使用 JSON Schema 2020-12。[测试](../apps/web/src/lib/chart-export/inote-json.test.ts)含同拍、变速、触摸、分支和连星。下面是人工编写的七分之四拍长按示例。

```json
{
  "milliBpm": 150000,
  "events": [
    { "at": 0, "type": "hold", "key": 4, "break": false, "ex": false, "length": [384, 7] }
  ]
}
```

- 每拍 96 tick，`at` 是从谱头起的整数 tick。初始速度和 `tempo` 事件的 `milliBpm` 都以千分之一 BPM 计。相同 tick 先处理变速。
- `length`、`wait`、`total` 和 `lengths` 中的每个时值以两个整数表示既约分数，单位为音符起点速度下的 tick。例如 384/7 tick 等于 4/7 拍。
- 键位从 1 到 8。触区保留 A1、B3、C 等名称。连星记录整条 `total` 或逐段 `lengths`，还原时保留两者的区别。检查 Schema 后还要检查事件顺序、分数约分和段数关系。
- 文件只含游玩逻辑。曲名、音频偏移、谱师、来源和原文排版由外部资料提供。需要逐字节还原原件时使用 Simai TXT。内部 [P0](inote-p0.md) 继续随 64 首一组的分片读取，下载卡片不单独提供 `.bin`。

## Sonolus / Minimai

1. 选择难度，可以单独下载 gzip 压缩的 `.level.gz`。它供工具读取，直接导入 Sonolus 需要收藏包。
2. 生成 `.scp` 时，选择自己已有、包含 Minimai 和默认资源的 Full 收藏包作为模板。读取器匹配 `minimai` 引擎版本 13、皮肤 4、特效 5、背景 2 和粒子 3，并检查当前难度所需的实体输入字段。模板里的旧关卡和无关资源不会一起导出。
3. 选择同曲 `.adx` 或 `.zip`，里面的 `maidata.txt`、`track.*` 和 `bg.*` 或 `cover.*` 应在同一目录。程序先核对所选难度的 P0 逻辑和音频偏移，难度单独的 `first_N` 优先。也可以同时选择 MP3、OGG 或 WAV 和 PNG 或 JPG，此时要自行保证音频裁切和偏移匹配。
4. 点击「生成 .scp」。整个过程在本机浏览器完成。不会上传文件、执行模板引擎或访问模板提供的 URL。归档使用模板中的资源，并按 Sonolus 的资源标识核验内容。需要手动保存的浏览器会在生成后显示下载按钮。

关卡按 [Minimai 的公开转换实现](https://github.com/YarNix/sonolus-minimai-engine/tree/08b2f2b87af96d7e485c58d7b5166029499a0b18/js)和 [Sonolus LevelData 结构](https://wiki.sonolus.com/level-specs/resources/level-data)输出。跨变速时先按有理数计算，再将最终拍数表示为 JavaScript 可写出的最近浮点值。播放器内部精度和判定另需实机验证。收藏包在 `inote/` 下附带所选难度的精确 JSON 和整首原始 `maidata.txt`。需要再次转换时用这两份，避免从浮点关卡反推时值。详见 [Sonolus 收藏包说明](https://wiki.sonolus.com/getting-started/explore/collections)和[本地打包测试](../apps/web/src/lib/sonolus/package.test.ts)。
