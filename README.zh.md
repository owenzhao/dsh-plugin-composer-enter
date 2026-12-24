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

微信输入法的语音「AI 整理」可能在一次组词里交出带换行的多段文字（例如三条编号）。安卓 Chromium 会为此把受管的文本节点移到最后一段，并新建若干 Lexical 不认识的段落节点；等 Lexical 的 DOM 对账跑完，模型里只剩最后一段，前面的段落整段消失。这是浏览器、输入法和 Lexical 之间的协调问题，跟按不按发送无关；普通粘贴走的是另一条路径，所以不受影响。

插件在 composer 的 Lexical 编辑器上加了两层守卫：

- 在 `beforeinput` 里记下这次 `insertCompositionText` 要替换的文本节点和范围。随后的 `input` 命令到达时，先用这份快照把被浏览器改坏的 DOM 和文本节点还原，再通过选择插入把完整的 `data` 交给 composer 原本的 `insertText` 路径；剩下的重复 `input` 和 `compositionend` 由插件收尾，Lexical 不会再拿尾部换行去拆一次。
- 仍保留原先那条「空载荷回车」守卫：组词收尾时 Lexical 派发的无事件对象回车不会发送消息；没有进入上面恢复路径的（例如别的输入法事件形态）也仍然不会误发。

这两层守卫不受上面的回车开关影响，桌面和手机都生效。多段语音的恢复只接管两个端点都落在同一个普通文本节点、且 data 带换行的 `insertCompositionText`；带引用芯片、跨节点选择或没有有效目标范围的情况沿用 Lexical 自己的处理，不猜测性回填。

## 安装

```sh
dsh plugin --profile <profile> add @owenzhao_is_here/dsh-composer-enter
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

多段语音的恢复用同样的办法挂在 `INPUT_COMMAND` 和 `COMPOSITION_END_COMMAND` 上，并在编辑器的根元素上以捕获阶段监听 `beforeinput`。`beforeinput` 只读保存目标文本节点、节点内偏移和替换前后需要核对的结构；`input` 时把 DOM 和节点还原，再调用 composer 自己的选择插入路径，所以不需要替换输入框，也没有复制 DSH 的布局或投影代码。它只用 Lexical 编辑器对象上的节点 API，以及 DOM 候选范围。

## 状态文件

浏览器端会把运行状态报给宿主，写在 `~/.dsh/state/composer-enter.json`（拦截次数、最近一次拦截时间、开关状态、输入法守卫的状态与拦截次数、多段语音恢复的次数与时间）。

## 自检

宿主路由 `GET /composer-enter/status` 会把 `instruction` 设为 `selftest` 时，浏览器会在当前页面里跑一次自检：给输入框一个光标，发一次裸回车，看它有没有变成换行（而不是发送），然后把输入框恢复原样。结果写回同一个状态文件的 `selftest` 字段，设置页也会显示。

宿主半侧改过之后需要重启 DSH 才会生效（浏览器半侧改完只要刷新页面）。
