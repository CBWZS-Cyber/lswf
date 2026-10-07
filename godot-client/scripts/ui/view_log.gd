extends RefCounted
## 战报视图：把快照里最近 40 行 log 逐行画出来。
##
## 从 main.gd 拆出（原文件 903 行）。只读 + 无回调，与 view_map 同属最安全的一批。
## 快照只带最近 40 行（server.js 的 `log.slice(-40)` / OfflineSession 同规则），
## 上游不裁剪 —— 长局的完整战报留在引擎侧，避免每回合广播整局历史。

const Kit := preload("res://scripts/ui/ui_kit.gd")

const LINE_FONT_SIZE: int = Kit.FS_CAPTION


static func render(ui: Dictionary, state: Dictionary) -> void:
	var box: Node = ui.log_box
	Kit.clear(box)
	var lines: Array = state.get("log", []) as Array
	if lines.is_empty():
		# 空状态必须给「下一步做什么」—— 现状是留一块全白的板子，玩家不知道干什么
		box.add_child(Kit.make_label("暂无战报 · 点地图上的据点，或用行动台添加动作",
			LINE_FONT_SIZE, false, Kit.INK3))
		return
	# 最新在下：快照的 log 是「旧的在前」，**正序**画 → 刚发生的事落在最下面，
	#   符合"从上往下读"的直觉（2026-10-07 由倒序改为正序，用户要求）。
	for i: int in range(lines.size()):
		box.add_child(Kit.make_label(Kit.to_str(lines[i]), LINE_FONT_SIZE))
	# 正序后自动滚到底 —— 否则条数一多，最新那条落在可视区外，得手动往下拉
	Kit.scroll_to_bottom(box)
