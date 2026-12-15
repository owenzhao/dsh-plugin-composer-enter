---
description: "面向 DeepSeek Harness 的 composer 键位插件：回车只换行，发送要按 ⌘/Ctrl+Enter。"
kind: "package-reference"
---

# @owenzhao_is_here/dsh-composer-enter

简体中文 | [English](./README.md)

> [DSH 插件总览](https://owenzhao.github.io/dsh-plugins/) · 我的 DeepSeek Harness 插件合集

把 DSH 输入框的回车键改掉：**回车只换行，发送按 ⌘/Ctrl+Enter**（或右上角的发送按钮）。

DSH 自带的键位里，Enter 发送是写死在 composer 键盘映射里的固定项（设置 → 键盘快捷键里那一行是灰色不可改的），所以这个插件在浏览器侧接管这一颗键。

![在 macOS 的 DSH 输入框中按回车后，草稿留在两行](docs/screenshot.png)

*macOS 真机截图：回车只换行，没有发送。*

## 行为

| 按键 | DSH 默认 | 装了插件之后 |
| --- | --- | --- |
| Enter | 发送 | 换行 |
| Shift+Enter | 换行 | 换行（不变） |
| ⌘/Ctrl+Enter | 发送（繁忙时用互补投递方式） | 不变 |
| 发送按钮 | 发送 | 不变 |

两个例外保持 DSH 原有行为：

- `/` 或 `@` 菜单打开时，Enter 归菜单（选中高亮项）。
- 草稿开头是已认领的斜杠命令时，Enter 仍然执行该命令。

手机端（软键盘）不拦截：那里的回车键是唯一的发送方式。

## 输入法守卫

语音输入会替你把消息发出去。输入法在「组词收尾」时，如果这一段的最后一个字符是换行（微信语音输入每遇到段落就会这样），Lexical 会派发一条 **没有事件对象** 的回车命令——没有 keydown，也没有 click。DSH 只在有事件对象时才检查组词态，所以这条命令直接提交了草稿里当时的内容：多段口述只会发出去一段，其余留在框里。

插件在 composer 的 Lexical 编辑器上加了一条守卫，把所有没有事件对象的回车吃掉：不发送，也不插换行。上屏的文本照常留在输入框里，按发送按钮才提交。这条守卫不受上面的回车开关影响，桌面和手机都生效。

## 安装

```sh
dsh plugin --profile <profile> add github:owenzhao/dsh-plugin-composer-enter
```

这个包是 bundle：`dsh.bundle.patch` 会自己插入 `composer-enter` 那一行，不需要再手动改 `cordis.patch.yml`。本地 checkout 用

```sh
dsh plugin --profile <profile> add link:/绝对路径/dsh-plugin-composer-enter
```

## 开关

设置 → 插件 → 「回车发送」：可以随时关掉，回到 DSH 默认行为。开关存在浏览器 localStorage（`dsh.composer-enter.enabled`）。

## 实现

DSH 的 Enter 键位注册在 CRITICAL 优先级，后来的插件覆盖不了，所以插件在 DOM 层接管：

1. 在 `document` 的捕获阶段拦下裸 Enter（带 ⌘/Ctrl/Alt/Shift 的一律放行）。
2. 确认事件来自 composer 自己的可编辑面（`[data-composer-input="true"]`）。
3. `preventDefault()` + `stopPropagation()`，然后把同一颗键以 Shift+Enter 的样子重新发给编辑器。

第 3 步是整个方案的关键：DSH 的键位对 Shift+Enter 是放行的（`if (event?.shiftKey === true) return false`），普通文本编辑器随后插入换行——和今天按 Shift+Enter 的效果完全一样。

输入法守卫走编辑器自己的命令表：先找出 composer 已经注册的那个 `KEY_ENTER_COMMAND` 对象，再用同一个对象以优先级 `12` 注册。`registerCommand` 会把优先级按 7 取模放进 CRITICAL 那一档、并在取模后不相等时插到队首，所以守卫排在 DSH 的处理函数前面，先吃掉那条空载荷的回车。

## 状态文件

浏览器端会把运行状态报给宿主，写在 `~/.dsh/state/composer-enter.json`（拦截次数、最近一次拦截时间、开关状态、输入法守卫的状态与拦截次数）。

## 自检

宿主路由 `GET /composer-enter/status` 会把 `instruction` 设为 `selftest` 时，浏览器会在当前页面里跑一次自检：给输入框一个光标，发一次裸回车，看它有没有变成换行（而不是发送），然后把输入框恢复原样。结果写回同一个状态文件的 `selftest` 字段，设置页也会显示。

宿主半侧改过之后需要重启 DSH 才会生效（浏览器半侧改完只要刷新页面）。
