extends Control
## 乱世五方 · 版本闸门（**启动时自动跑**）
##
## 一条链路：**探测 → 弹层告知 → 玩家点下载 → 后台下载 → 重启生效**。
## 任何一步都留了"先玩着"的退路，绝不把玩家钉在弹窗上。
##
## 🔴 铁律一：任何一步失败都只是"没更新成"，**绝不挡住玩家进游戏**。
## 🔴 铁律二：**检测在所有非网页环境都跑**（编辑器 / DEBUG 里也跑 —— 开发时同样需要
##    看见线上版本）；但**只有独立桌面版会自动下载**：
##    编辑器里跑会把 `_update/` 写进 Godot 安装目录，那是绝对不能碰的。
## 🔴 铁律三：更新走 **OSS 直链**（清单里的签名 URL），不过那台 3 Mbps 的小服务器。

signal notice_closed(go_offline: bool)

const AutoUpdateScript := preload("res://scripts/ui/auto_update.gd")
const VersionProbeScript := preload("res://scripts/ui/version_probe.gd")
const VersionNoticeScript := preload("res://scripts/ui/version_notice.gd")

var _probe: Node
var _updater: Node
var _notice: Control
var _last: Dictionary = {}


func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	# 自己是覆盖层：不挡下面卡片的按钮（弹层自己会挡）
	mouse_filter = Control.MOUSE_FILTER_IGNORE

	_notice = VersionNoticeScript.new()
	add_child(_notice)
	_notice.dismissed.connect(_on_dismissed)
	_notice.download_requested.connect(_on_download)
	_notice.retry_requested.connect(_on_download)
	_notice.apply_requested.connect(_on_apply)

	_updater = AutoUpdateScript.new()
	add_child(_updater)
	_updater.progress.connect(_on_progress)
	_updater.update_ready.connect(_on_ready)
	_updater.failed.connect(_on_failed)

	_probe = VersionProbeScript.new()
	add_child(_probe)
	_probe.probed.connect(_on_probed)


## 开跑（开始界面 `_ready` 调用）
func run() -> void:
	if not _applies():
		return
	# 上次已下好却一直没重启 → 直接报就绪，免得重复下几十 MB
	var pv: String = _updater.prepared_version()
	if pv != "":
		_notice.set_ready(pv)
		_notice.visible = true
		return
	_probe.run()


## 网页版刷新即最新，不需要这套；无头（回归测试）不该发网络请求
func _applies() -> bool:
	if OS.has_feature("web"):
		return false
	return DisplayServer.get_name() != "headless"


## 能否**自动**下载并替换：只有独立运行的桌面版
func _can_auto() -> bool:
	if OS.has_feature("editor"):
		return false
	return _applies()


func _on_probed(state: Dictionary) -> void:
	_last = state
	# 一切正常 → 静默。启动时不该为"没事发生"打扰玩家
	if str(state.get("level", "ok")) == "ok":
		return
	_notice.show_notice(state, _can_auto())


func _on_download() -> void:
	_notice.set_progress(0.0, "正在准备下载 v%s…" % str(_last.get("latest", "")))
	_updater.start_with(_last)


func _on_progress(ratio: float, text: String) -> void:
	_notice.set_progress(ratio, text)


func _on_ready(version: String) -> void:
	_notice.visible = true
	_notice.set_ready(version)


func _on_failed(reason: String) -> void:
	_notice.visible = true
	_notice.set_failed(reason)


func _on_apply() -> void:
	_updater.apply_now()


## 玩家选了"先玩着"。go_offline = 顺手切离线（版本不兼容时最省事的退路）
func _on_dismissed(go_offline: bool) -> void:
	notice_closed.emit(go_offline)
