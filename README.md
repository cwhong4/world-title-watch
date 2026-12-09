# world-title-watch

**在 DSH 里，你把某段对话的标题改成日期，那一段就自动变成日记。**

喜欢的话加个星标哦。

---

## 干什么

不用点“保存”，也不用导出。聊完把标题改成 `2026-12-09`，它自己把整段对话记下来；哪天不想记了，标题改回普通名字，那份记录也跟着删掉。

```text
你把标题改成「2026-12-09」
        ↓（20 秒内）
$DSH_HOME/worlds/<世界名>/diary/记录-2026-12-09-session-xxx.md
```

文件长这样：

```markdown
---
date: 2026-12-09
session: session-1c54968d-…
title: 2026-12-09
updated: 2026-12-09T12:20:01.000Z
---

# 2026-12-09（session-1c54968d-…）

主人把这个会话命名为日期，所以它的对话要记下来。

**你**（10:12）：今天做点什么。

**她**（10:13）：睡到十一点才醒，梦到在改代码。
```

---

## 三条规矩

1. **只认你手动改的名字**。标题事件里 `source.kind === 'user'` 才算；系统自动起的标题哪怕长得像日期，也不记。
2. **标题改回去，记录就删**。不是留着变成孤儿文件。
3. **同一段不会重复写**。靠文件大小 + mtime 判断有没有变，变了才重写。

---

## 认哪几种日期

| 写成 | 认不认 |
|---|---|
| `2026-12-09` | ✅ |
| `2026.12.9` | ✅ |
| `2026/12/9` | ✅ |
| `2026年12月9日` | ✅ |
| `12-09` | ✅ 补成今年的 |
| `2026-12-09 日记` | ❌ 整串必须是日期 |

---

## 装

```bash
bash install.sh
```

复制到 `$DSH_HOME/local-plugins/world-title-watch/`，并在 profile 的 `cordis.patch.yml` 里登记一行。装完重启一次 DSH。

也可以走包安装：

```bash
dsh plugin --profile web add link:/path/to/world-title-watch
```

### 日记写到哪个目录

按世界的配置来：`$DSH_HOME/worlds/<世界名>/world.json` 或 `config.json` 里的 `diaryDir`；没配就是 `<世界名>/diary/`。没有 `worlds/` 目录时落到 `$DSH_HOME/world-title-watch/`。

---

## 它能被别的插件读

`$DSH_HOME/world-title-watch/state.json` 里记着哪些会话已经记进日记：

```json
{
  "sessions": {
    "session-1c54968d-…": {
      "stamp": "27419:1796790000000",
      "title": "2026-12-09",
      "titleSource": "user",
      "recorded": true,
      "dateStr": "2026-12-09"
    }
  }
}
```

`recorded: true` + `dateStr` 就是「这段算记忆对话」。所以别的插件可以顺着这个判断，比如 [mood-diary-sync](https://github.com/cwhong4/mood-dm-watch/tree/main/diary-sync) 就是拿它来决定心情该读哪几段对话。

---

## 配置

| 环境变量 | 默认 | 作用 |
|---|---|---|
| `WATCH_ROOT` / `DSH_HOME` | `~/.dsh` | |
| `WATCH_POLL_MS` | `20000` | 多久扫一次 |

日志：`$DSH_HOME/world-title-watch/watch.log`（只留最近 400 行）

---

## 和谁一起用

- [mood-dm-watch](https://github.com/cwhong4/mood-dm-watch) —— 按心情的概率，用 B 站私信主动找你
- 其中的 [diary-sync](https://github.com/cwhong4/mood-dm-watch/tree/main/diary-sync) —— 让心情只跟着这些日期会话走
- [dsh-dm-reply](https://github.com/cwhong4/dsh-dm-reply) —— 收到私信 / 视频 @ 就回一句

---

## License

MIT
