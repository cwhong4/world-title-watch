#!/usr/bin/env bash
# 把 world-title-watch 装进 DSH：复制到 $DSH_HOME/local-plugins/，并登记到 cordis.patch.yml。
set -euo pipefail

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DSH_HOME_DIR="${DSH_HOME:-$HOME/.dsh}"
PROFILE="${DSH_PROFILE:-web}"
DEST="$DSH_HOME_DIR/local-plugins/world-title-watch"
PATCH="$DSH_HOME_DIR/profiles/$PROFILE/cordis.patch.yml"

echo "DSH_HOME = $DSH_HOME_DIR"
echo "profile  = $PROFILE"

[ -d "$DSH_HOME_DIR" ] || { echo "找不到 $DSH_HOME_DIR —— 先跑一次 DSH，或 export DSH_HOME=..." >&2; exit 1; }

mkdir -p "$(dirname "$DEST")"
if [ "$SRC_DIR" != "$DEST" ]; then
  rm -rf "$DEST"; mkdir -p "$DEST"
  cp -r "$SRC_DIR"/. "$DEST"/
  rm -rf "$DEST/.git"
fi
echo "已复制到 $DEST"

if [ -f "$PATCH" ]; then
  if grep -q "world-title-watch" "$PATCH"; then
    echo "cordis.patch.yml 里已经有 world-title-watch，跳过"
  else
    cat >> "$PATCH" <<PATCHEND

# world-title-watch：只有标题被改成日期的会话，才进日记
- insert:
    - id: world-title-watch
      name: $DEST/index.mjs
PATCHEND
    echo "已登记到 $PATCH"
  fi
else
  echo "没找到 $PATCH —— 手动把下面这段加到 cordis.patch.yml："
  echo "- insert:"
  echo "    - id: world-title-watch"
  echo "      name: $DEST/index.mjs"
fi

cat <<EOF2

装好了。接下来：
  1) 重启一次 DSH
  2) 随便开一段对话，聊完把标题改成日期（2026-12-09 / 2026.12.9 / 12-09 都认）
  3) 日记会出现在世界目录下：\$DSH_HOME/worlds/<世界名>/diary/

日志：$DSH_HOME_DIR/world-title-watch/watch.log
EOF2
