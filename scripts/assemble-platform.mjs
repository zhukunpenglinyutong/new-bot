import cp from 'node:child_process'
import fs from 'node:fs'

// 平台产物的收尾：migrations 与 console 静态页随 bundle 走，运行时目录自包含。
fs.cpSync('platform/server/db/migrations', 'dist-platform/migrations', { recursive: true })
fs.cpSync('platform/server/console/dist', 'dist-platform/console/dist', { recursive: true })
process.stdout.write('dist-platform assembled: main.js + migrations + console/dist' + String.fromCharCode(10))
