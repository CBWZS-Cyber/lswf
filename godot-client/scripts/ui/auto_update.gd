extends Node
## 乱世五方 · 自动更新器（**只对桌面版有效**）
##
## 流程：查 version.json → 有新版 → 后台下载 zip → 解压出 exe → 写更新脚本 → 报告就绪。
##   玩家点「重启更新」后，脚本在**主程序退出之后**替换 exe 并重新启动 ——
##   Windows 下运行中的 exe **不能覆盖自己**，必须借外部脚本绕开。
##
## 🔴 铁律一：更新**永不阻塞游戏**。任何一步失败都只是"没更新成"，玩家照常能玩。
## 🔴 铁律二：导出预设 `binary_format/embed_pck=true` → 桌面版是**单文件 exe**，
##    所以"更新"＝换掉那一个文件（zip 里也只有它 + README）。
## 🔴 铁律三：更新脚本必须**纯 ASCII**。Godot 写出的文件是不带 BOM 的 UTF-8，
##    cmd 读到中文会乱码，所以脚本里一律用通配符（`*.exe`）**不写死「乱世五方.exe」**；
##    同理脚本**不写中文提示语**。
## 🔴 铁律四：更新走 **OSS 直链**（version.json 里的签名 URL），不经过那台 3 Mbps 的小服务器。

signal progress(ratio: float, text: String)
signal update_ready(version: String)
signal failed(reason: String)

## 小于它的一律当成"下错了"（错误页 / 半截包）
const MIN_ZIP_BYTES: int = 1048576


var _http: HTTPRequest
var _latest: String = ""
var _url: String = ""
var _dir: String = ""
var _polling: bool = false


func _ready() -> void:
	_http = HTTPRequest.new()
	_http.use_threads = true
	add_child(_http)
	_http.request_completed.connect(_on_downloaded)
	set_process(false)


## 游戏目录下的 `_update/`（新 exe 与更新脚本都放这）
func update_dir() -> String:
	if _dir == "":
		_dir = OS.get_executable_path().get_base_dir().path_join("_update")
	return _dir


## 上次已下载就绪却没重启 → 直接报就绪，**免得重复下几十 MB**
func prepared_version() -> String:
	var tag: String = update_dir().path_join("version.txt")
	if not FileAccess.file_exists(tag):
		return ""
	var f := FileAccess.open(tag, FileAccess.READ)
	return f.get_as_text().strip_edges() if f != null else ""


## 入口：清单结论已由 `version_probe` 探好，这里**只管下载**（不再自己查一遍网络）
func start_with(state: Dictionary) -> void:
	_latest = str(state.get("latest", ""))
	_url = str(state.get("url", ""))
	if _url == "":
		failed.emit("更新清单里没有下载地址")
		return
	_download()


func _download() -> void:
	var dir: String = update_dir()
	DirAccess.make_dir_recursive_absolute(dir)
	# 清掉上次残留，避免半截文件被当成完整的
	_http.cancel_request()
	var zip_path: String = dir.path_join("lswf.zip")
	DirAccess.remove_absolute(zip_path)
	_http.download_file = zip_path
	if _http.request(_url) != OK:
		failed.emit("无法开始下载")
		return
	_polling = true
	set_process(true)
	progress.emit(0.0, "正在下载 v%s…" % _latest)


## 进度轮询（HTTPRequest 不主动报进度，得每帧问一次）
func _process(_dt: float) -> void:
	if not _polling:
		return
	var got: int = _http.get_downloaded_bytes()
	var total: int = _http.get_body_size()
	if total > 0:
		progress.emit(clampf(float(got) / float(total), 0.0, 1.0),
			"正在下载 v%s（%.1f / %.1f MB）" % [_latest, got / 1048576.0, total / 1048576.0])
	else:
		progress.emit(0.0, "正在下载 v%s（已 %.1f MB）" % [_latest, got / 1048576.0])


func _on_downloaded(result: int, code: int, _h: PackedStringArray, _body: PackedByteArray) -> void:
	_polling = false
	set_process(false)
	if result != HTTPRequest.RESULT_SUCCESS:
		failed.emit("下载中断（result=%d）" % result)
		return
	if code != 200:
		failed.emit("下载失败：服务器返回 %d" % code)
		return
	var zip_path: String = update_dir().path_join("lswf.zip")
	var f := FileAccess.open(zip_path, FileAccess.READ)
	var sz: int = f.get_length() if f != null else 0
	if sz < MIN_ZIP_BYTES:
		failed.emit("下载的文件不完整（%d 字节）" % sz)
		return
	progress.emit(1.0, "正在解压…")
	var err: String = _extract(zip_path, update_dir().path_join("new"))
	if err != "":
		failed.emit(err)
		return
	_write_marker()
	_write_updater()
	update_ready.emit(_latest)


## 从 zip 里抠出 exe 写到 new/（Godot 自带 ZIPReader，不必调外部程序）
func _extract(zip_path: String, out_dir: String) -> String:
	var z := ZIPReader.new()
	if z.open(zip_path) != OK:
		return "压缩包打不开（下载可能不完整）"
	var entry: String = ""
	for f in z.get_files():
		if f.get_extension().to_lower() == "exe":
			entry = f
			break
	if entry == "":
		z.close()
		return "压缩包里没有 exe"
	var data: PackedByteArray = z.read_file(entry)
	z.close()
	if data.size() < MIN_ZIP_BYTES:
		return "解压出的 exe 异常（%d 字节）" % data.size()
	DirAccess.make_dir_recursive_absolute(out_dir)
	var out: String = out_dir.path_join("new.exe")
	var fp := FileAccess.open(out, FileAccess.WRITE)
	if fp == null:
		return "无法写入新版本文件（磁盘满或没权限？）"
	fp.store_buffer(data)
	fp.close()
	return ""


## 版本标记：下次启动据此判断"上次下好了没重启"，不必重复下载
func _write_marker() -> void:
	var fp := FileAccess.open(update_dir().path_join("version.txt"), FileAccess.WRITE)
	if fp != null:
		fp.store_string(_latest)
		fp.close()


## 更新脚本：等主程序退出 → 覆盖 exe → 重新启动 → 清理 → 自删。
##   全程用通配符、**不含一个中文字**（见铁律三）；重试 60 次仍失败则停下并提示手动处理，
##   免得权限问题导致脚本无限空转。
func _write_updater() -> void:
	var lines: PackedStringArray = PackedStringArray([
		"@echo off",
		"setlocal enabledelayedexpansion",
		"title Updating...",
		"cd /d \"%~dp0..\"",
		"rem wait for the game to release the exe file",
		"timeout /t 3 /nobreak >nul",
		"set /a n=0",
		":retry",
		"for %%f in (*.exe) do copy /Y \"%~dp0new\\new.exe\" \"%%~ff\" >nul 2>&1",
		"if not errorlevel 1 goto done",
		"set /a n+=1",
		"if !n! gtr 60 goto giveup",
		"timeout /t 1 /nobreak >nul",
		"goto retry",
		":giveup",
		"echo Update failed. Please copy _update\\new\\new.exe over the game exe manually.",
		"pause",
		"exit /b 1",
		":done",
		"for %%f in (*.exe) do start \"\" \"%%f\"",
		"timeout /t 2 /nobreak >nul",
		"rd /s /q \"%~dp0new\" >nul 2>&1",
		"del /f /q \"%~dp0version.txt\" >nul 2>&1",
		"(goto) 2>nul & del /f /q \"%~f0\"",
	])
	var fp := FileAccess.open(update_dir().path_join("apply_update.bat"), FileAccess.WRITE)
	if fp != null:
		fp.store_string("\r\n".join(lines) + "\r\n")
		fp.close()


## 现在就应用：拉起更新脚本（独立进程）→ 主动退出主程序。
##   ⚠️ 调用方负责先征得玩家同意 —— 退出会中断正在进行的对局。
func apply_now() -> void:
	var bat: String = update_dir().path_join("apply_update.bat")
	if not FileAccess.file_exists(bat):
		return
	OS.create_process("cmd.exe", ["/c", bat])
	await get_tree().create_timer(0.4).timeout
	get_tree().quit()
