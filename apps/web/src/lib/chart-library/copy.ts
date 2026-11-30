import type { Locale } from "@/lib/i18n";

export const CHART_LIBRARY_PATH = "/library";
export const LIBRARY_CHANGED_EVENT = "astrodx:chart-library-changed";

const copy = {
  zh: {
    title: "谱面管理", description: "站内下载的谱面会自动显示在这里。可批量改名、分组，再重新打包。",
    emptyTitle: "谱面库是空的", emptyHint: "在站内下载并保存谱面后，它会出现在这里。",
    loading: "正在读取谱面库…", undo: "撤销", previous: "上一页", nextPage: "下一页",
    browse: "去找谱", library: "本机谱面库", details: "查看原谱", all: "全部谱面", ungrouped: "未分组", groupList: "分组",
    search: "搜索谱名、曲师或分组", sort: "排序", newest: "最近下载", name: "按名称", groupSort: "按分组",
    noResults: "没有符合条件的谱面", selected: "已选", selectVisible: "全选当前结果", clear: "取消选择",
    rename: "批量改名", renameMode: "规则", template: "名称模板", replace: "查找替换",
    find: "查找", replacement: "替换为", tokens: "{title} 原曲名 · {name} 当前名称 · {group} 分组 · {index} 序号",
    preview: "改名预览", original: "原名称", next: "新名称", apply: "应用", cancel: "取消",
    move: "移动分组", moveLabel: "输入新分组或选已有分组", emptyGroup: "留空可取消分组",
    export: "导出", exportFormat: "文件格式", exportName: "导出文件名",
    exportHint: "按当前名称和分组重新下载打包。多个分组分别打包。", prepare: "生成文件",
    remove: "移除", confirmRemove: "从谱面库移除所选记录？已下载到系统的文件仍在。",
    exportQueued: "已加入下载队列", updated: "已更新谱面", removed: "已移除谱面",
    storageError: "无法写入谱面库。请检查浏览器存储权限。",
    exportError: "导出失败。请检查可用空间，或分成较小批次导出。",
  },
  en: {
    title: "Chart library", description: "Charts downloaded on this site appear here. Rename them, organize them into groups, and download a new pack.",
    emptyTitle: "Your library is empty", emptyHint: "Save a chart downloaded on this site and it will appear here.",
    loading: "Loading library…", undo: "Undo", previous: "Previous", nextPage: "Next",
    browse: "Browse charts", library: "Local chart library", details: "View original chart", all: "All charts", ungrouped: "Ungrouped", groupList: "Groups",
    search: "Search titles, artists, or groups", sort: "Sort", newest: "Recently downloaded", name: "By name", groupSort: "By group",
    noResults: "No matching charts", selected: "Selected", selectVisible: "Select all results", clear: "Clear selection",
    rename: "Rename", renameMode: "Rule", template: "Name template", replace: "Find and replace",
    find: "Find", replacement: "Replace with", tokens: "{title} Original title · {name} Current name · {group} Group · {index} Number",
    preview: "Rename preview", original: "Current name", next: "New name", apply: "Apply", cancel: "Cancel",
    move: "Move to group", moveLabel: "Choose an existing group or enter a new one", emptyGroup: "Leave blank to ungroup",
    export: "Export", exportFormat: "File format", exportName: "Export filename",
    exportHint: "Downloads a new pack with your names and groups. Each group is packed separately.", prepare: "Prepare file",
    remove: "Remove", confirmRemove: "Remove these charts from your library? Your downloaded files will stay on your device.",
    exportQueued: "Added to the download queue", updated: "Charts updated", removed: "Charts removed",
    storageError: "Could not write to the chart library. Check browser permissions and available storage.",
    exportError: "Export failed. Check storage space or export smaller batches.",
  },
  ja: {
    title: "譜面ライブラリ", description: "このサイトでダウンロードした譜面を整理し、名前やグループを一括で変更して再ダウンロードできます。",
    emptyTitle: "譜面がありません", emptyHint: "このサイトでダウンロードした譜面を保存すると、ここに表示されます。",
    loading: "ライブラリを読み込み中…", undo: "元に戻す", previous: "前へ", nextPage: "次へ",
    browse: "譜面を探す", library: "端末内の譜面", details: "元の譜面を開く", all: "すべての譜面", ungrouped: "未分類", groupList: "グループ",
    search: "曲名、アーティスト、グループを検索", sort: "並べ替え", newest: "ダウンロードが新しい順", name: "名前順", groupSort: "グループ順",
    noResults: "該当する譜面がありません", selected: "選択済み", selectVisible: "検索結果をすべて選択", clear: "選択を解除",
    rename: "一括改名", renameMode: "ルール", template: "名前のテンプレート", replace: "検索と置換",
    find: "検索する文字列", replacement: "置換後の文字列", tokens: "{title} 元の曲名 · {name} 現在の名前 · {group} グループ · {index} 連番",
    preview: "変更前の確認", original: "現在の名前", next: "新しい名前", apply: "適用", cancel: "キャンセル",
    move: "グループを移動", moveLabel: "既存のグループを選ぶか、新しい名前を入力", emptyGroup: "空欄でグループを解除",
    export: "書き出す", exportFormat: "ファイル形式", exportName: "ファイル名",
    exportHint: "指定した名前とグループでパックを作成します。グループごとに別ファイルになります。", prepare: "書き出し準備",
    remove: "削除", confirmRemove: "ライブラリから選択した譜面を削除しますか？端末に保存したファイルは残ります。",
    exportQueued: "ダウンロードキューに追加しました", updated: "譜面を更新しました", removed: "譜面を削除しました",
    storageError: "ライブラリに書き込めませんでした。権限と空き容量を確認してください。",
    exportError: "書き出せませんでした。空き容量を確認するか、小分けにしてお試しください。",
  },
} as const;

export function chartLibraryCopy(locale: Locale) {
  return copy[locale];
}
