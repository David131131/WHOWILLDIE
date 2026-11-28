#!/bin/bash
# Mac: double-click to start LAN play. Friends on the same Wi-Fi open the address it prints.
cd "$(dirname "$0")" || exit 1
if ! command -v npm >/dev/null 2>&1; then
  echo "没找到 Node.js。先去 https://nodejs.org 下载安装 LTS 版本，然后再双击这个文件。"
  read -r -p "按回车关闭……"
  exit 1
fi
[ -d node_modules ] || npm install
npm run lan
read -r -p "服务器停了，按回车关闭……"
