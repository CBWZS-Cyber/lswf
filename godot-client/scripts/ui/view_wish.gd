extends RefCounted
## 许愿区视图：控制「许愿面板 / 输入框 / 已许愿提示」三块的可见性。
##
## 从 main.gd 拆出（原文件 903 行）。只读 + 无回调 —— 真正的提交动作在 main 的 _do_wish()。
##
## 【离线模式】许愿已实现：offline_session.send_wish 调用 scripts/rules/wish.gd
##   （resolveWishByGM 的 GDScript 移植版），本地直接做"天道公断"并广播状态，
##   与联机版表现一致。本视图只负责按 state 控制面板可见性。

const Kit := preload("res://scripts/ui/ui_kit.gd")


static func render(ui: Dictionary, state: Dictionary) -> void:
	var my: String = Kit.to_str(state.get("yourFaction"))
	var fcs: Dictionary = state.get("factions", {}) as Dictionary
	var fc: Dictionary = fcs.get(my, {}) as Dictionary

	var playable: bool = my != "" \
		and Kit.to_str(state.get("status")) == "PLAYING" \
		and fc.get("alive", true) != false

	var panel: Control = ui.wish_panel
	panel.visible = playable
	if not playable:
		return

	var used: bool = fc.get("wishUsed", false) == true
	(ui.wish_input_box as Control).visible = not used
	(ui.wish_used_lbl as Control).visible = used
