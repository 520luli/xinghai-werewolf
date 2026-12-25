#!/usr/bin/env node
'use strict';
/* =========================================================================
 * 《星海狼人杀》零依赖 Node 服务器（v2.0.0）
 *  - 静态托管单文件游戏（深空疑云.html / index.html）
 *  - REST：账号注册/登录、云同步、排行榜、好友、私信、公告、举报、作者后台
 *  - WebSocket（手写 RFC6455）：联机房间 4–20 人 + 观战 + 房间密码、25 职业全开放、段位分
 *  - 反爬 / 反作弊：UA 过滤、蜜罐路径、IP 限流、登录锁定、WS 限频、严格校验
 * 用法：node server.js [端口]     环境变量：PORT、ADMIN_NAME
 * ========================================================================= */
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');

const ROOT = __dirname;
const PORT = +(process.env.PORT || process.argv[2] || 8080);
const DATA_FILE = process.env.DATA_FILE ? path.resolve(process.env.DATA_FILE) : path.join(ROOT, 'data.json');
const HTML_FILE = fs.existsSync(path.join(ROOT, '星海狼人杀.html')) ? path.join(ROOT, '星海狼人杀.html') : path.join(ROOT, 'index.html');
const ADMIN_NAME = process.env.ADMIN_NAME || '';
const FAST = process.env.SKYWOLF_FAST === '1'; // 仅自动化测试用：缩短冷却与会议时长

/* 复用 data.js（同源数据，避免两份数值漂移） */
/* 内嵌 data.js 数据（单文件部署，无需 src 目录） */
const dataSrc = "'use strict';\n/* =========================================================================\n * 《星海狼人杀》 v2.0 数据与常量 · ruleset: starwolf-2.0\n * 6 张地图 · 25 种职业 · 24 个任务小游戏 · 5 种玩法 · 98 件商店物品 · 7 个段位\n * ========================================================================= */\nconst GAME_NAME = '星海狼人杀';\nconst RULESET = 'starwolf-2.0';\nconst VERSION = '2.0.0';\n\nconst CFG = {\n  TILE: 32,\n  SPEED_CREW: 4.5, SPEED_IMP: 4.8,\n  RADIUS: 0.32,\n  VISION_CREW: 6.5, VISION_IMP: 8.5, VISION_DARK: 2.0,\n  KILL_RANGE: 1.2, KILL_CD: 25,\n  MEET_DISCUSS: 30, MEET_VOTE: 45,\n  EMERGENCY_CD: 20,\n  SAB_CD: 15, O2_TIME: 40, REACTOR_TIME: 45, FIRE_TIME: 30, METEOR_TIME: 25, LOCK_TIME: 15,\n  SHIELD_TIME: 15, TRACK_TIME: 20, BARRICADE_TIME: 10, PHANTOM_TIME: 8, SHAPE_TIME: 15, BOMB_TIME: 10, TRAP_TIME: 12,\n  AI_TASK_TIME: 3.0,\n  EVENT_EVERY: 42, EVENT_DUR: 9,\n  HIDE_TIME: 100,\n};\n\nconst COLORS = [\n  { n: '红', c: '#FF4D5A' }, { n: '蓝', c: '#3E7BFF' }, { n: '绿', c: '#2FE07A' }, { n: '粉', c: '#FF6FD0' }, { n: '橙', c: '#FF9A2E' },\n  { n: '黄', c: '#FFE14A' }, { n: '黑', c: '#4A5468' }, { n: '白', c: '#EAF2FF' }, { n: '紫', c: '#A56BFF' }, { n: '棕', c: '#A8703A' },\n  { n: '青', c: '#2FF3FF' }, { n: '青柠', c: '#9BFF4A' }, { n: '紫红', c: '#E040A8' }, { n: '灰', c: '#93A3B8' }, { n: '薄荷', c: '#7FF0C8' },\n  { n: '珊瑚', c: '#FF8A80' }, { n: '金', c: '#FFC93C' }, { n: '天蓝', c: '#5FC8FF' }, { n: '橄榄', c: '#C6D93B' }, { n: '桃', c: '#FFB07A' },\n];\n\nconst HATS = [\n  { id: 'h0', n: '不戴', e: '', price: 0 },\n  { id: 'h1', n: '派对帽', e: '🎉', price: 200 }, { id: 'h2', n: '厨师帽', e: '👨‍🍳', price: 300 }, { id: 'h3', n: '海盗帽', e: '🏴‍☠️', price: 400 },\n  { id: 'h4', n: '太空头盔', e: '🪖', price: 350 }, { id: 'h5', n: '猫耳', e: '🐱', price: 250 }, { id: 'h6', n: '兔耳', e: '🐰', price: 250 },\n  { id: 'h7', n: '恶魔角', e: '😈', price: 450 }, { id: 'h8', n: '灯泡', e: '💡', price: 200 }, { id: 'h9', n: '花盆', e: '🪴', price: 300 },\n  { id: 'h10', n: '垃圾桶', e: '🗑️', price: 200 }, { id: 'h11', n: '皇冠', e: '👑', price: 900 }, { id: 'h12', n: '耳机', e: '🎧', price: 300 },\n  { id: 'h13', n: '牛仔帽', e: '🤠', price: 400 }, { id: 'h14', n: '警帽', e: '👮', price: 350 }, { id: 'h15', n: '学士帽', e: '🎓', price: 500 },\n  { id: 'h16', n: '圣诞帽', e: '🎅', price: 400 }, { id: 'h17', n: '天线', e: '📡', price: 250 }, { id: 'h18', n: '蝴蝶结', e: '🎀', price: 200 },\n  { id: 'h19', n: '云朵', e: '☁️', price: 300 }, { id: 'h20', n: '火焰', e: '🔥', price: 600 }, { id: 'h21', n: '月亮', e: '🌙', price: 500 },\n  { id: 'h22', n: '星星', e: '⭐', price: 300 }, { id: 'h23', n: '恐龙', e: '🦖', price: 700 }, { id: 'h24', n: '光环', e: '😇', price: 800 },\n  { id: 'h25', n: '狼耳', e: '🐺', price: 800 }, { id: 'h26', n: '狐狸耳', e: '🦊', price: 650 }, { id: 'h27', n: '熊猫', e: '🐼', price: 750 },\n  { id: 'h28', n: '棒球帽', e: '🧢', price: 450 }, { id: 'h29', n: '魔术帽', e: '🎩', price: 700 }, { id: 'h30', n: '星球', e: '🪐', price: 850 },\n  { id: 'h31', n: '蘑菇', e: '🍄', price: 500 }, { id: 'h32', n: '章鱼', e: '🐙', price: 600 }, { id: 'h33', n: '独角兽', e: '🦄', price: 950 },\n  { id: 'h34', n: '南瓜灯', e: '🎃', price: 550 }, { id: 'h35', n: '外星人', e: '👽', price: 650 }, { id: 'h36', n: '机器人', e: '🤖', price: 700 },\n];\n\nconst PETS = [\n  { id: 'p0', n: '不带', e: '', price: 0 },\n  { id: 'p1', n: '小机器人', e: '🤖', price: 500 }, { id: 'p2', n: '太空猫', e: '🐱', price: 600 }, { id: 'p3', n: '外星鸡', e: '🐤', price: 500 },\n  { id: 'p4', n: '迷你飞碟', e: '🛸', price: 800 }, { id: 'p5', n: '小行星', e: '🪨', price: 500 }, { id: 'p6', n: '小火箭', e: '🚀', price: 700 },\n  { id: 'p7', n: '水母', e: '🪼', price: 900 }, { id: 'p8', n: '盆栽', e: '🪴', price: 500 }, { id: 'p9', n: '悬浮球', e: '⚪', price: 500 },\n  { id: 'p10', n: '小卫星', e: '🛰️', price: 900 }, { id: 'p11', n: '太空狗', e: '🐶', price: 700 }, { id: 'p12', n: '迷你飞船', e: '🚁', price: 1200 },\n  { id: 'p13', n: '小企鹅', e: '🐧', price: 650 }, { id: 'p14', n: '小海龟', e: '🐢', price: 600 }, { id: 'p15', n: '蝴蝶', e: '🦋', price: 550 },\n  { id: 'p16', n: '小章鱼', e: '🐙', price: 700 }, { id: 'p17', n: '小狐狸', e: '🦊', price: 750 }, { id: 'p18', n: '小青蛙', e: '🐸', price: 550 },\n  { id: 'p19', n: '蜜蜂', e: '🐝', price: 600 }, { id: 'p20', n: '小恐龙', e: '🦕', price: 1000 }, { id: 'p21', n: '像素怪', e: '👾', price: 900 },\n  { id: 'p22', n: '小星星', e: '🌟', price: 800 },\n];\n\nconst TITLES = [\n  { id: 't0', n: '星海新兵', price: 0 }, { id: 't1', n: '老练乘员', price: 300 }, { id: 't2', n: '火眼金睛', price: 500 },\n  { id: 't3', n: '任务狂魔', price: 600 }, { id: 't4', n: '社交达人', price: 400 }, { id: 't5', n: '太空园丁', price: 300 },\n  { id: 't6', n: '星海旅人', price: 500 }, { id: 't7', n: '潜伏大师', price: 800 }, { id: 't8', n: '星舰传奇', price: 1000 },\n  { id: 't9', n: '疑云终结者', price: 1000 },\n  { id: 't10', n: '星海领主', price: 1500 }, { id: 't11', n: '猎狼人', price: 900 }, { id: 't12', n: '戏精本精', price: 700 },\n  { id: 't13', n: '福尔摩斯', price: 900 }, { id: 't14', n: '五湖四海', price: 800 }, { id: 't15', n: '摸鱼冠军', price: 500 },\n  { id: 't16', n: '大乱斗之王', price: 1000 }, { id: 't17', n: '最佳情侣', price: 800 },\n];\n\nconst SHOP_ITEMS = [];\nCOLORS.forEach((c, i) => SHOP_ITEMS.push({ id: 'c' + i, kind: 'color', n: c.n + '色', e: '', price: i < 10 ? 0 : 200, c: c.c }));\nHATS.forEach(h => SHOP_ITEMS.push({ id: h.id, kind: 'hat', n: h.n, e: h.e, price: h.price }));\nPETS.forEach(p => SHOP_ITEMS.push({ id: p.id, kind: 'pet', n: p.n, e: p.e, price: p.price }));\nTITLES.forEach(t => SHOP_ITEMS.push({ id: t.id, kind: 'title', n: t.n, e: '', price: t.price }));\nconst ITEM_BY_ID = Object.fromEntries(SHOP_ITEMS.map(i => [i.id, i]));\n\n/* =========================== 25 个职业（船员 12 / 潜伏者 7 / 中立 6） =========================== */\nconst ROLES = [\n  { id: 'crew', n: '乘员', team: 'crew', e: '👷', d: '没有特殊技能，专心完成任务、观察与投票。', cd: 0, uses: 0, sk: '' },\n  { id: 'sheriff', n: '警长', team: 'crew', e: '🤠', d: '主动击杀怀疑对象；若杀到非敌对阵营，自己当场死亡。', cd: 30, uses: 99, sk: 'kill' },\n  { id: 'medic', n: '医生', team: 'crew', e: '🩺', d: '给最近的一名其他玩家加 15 秒护盾，挡下一次击杀。每局 2 次。', cd: 25, uses: 2, sk: 'medic' },\n  { id: 'engineer', n: '工程师', team: 'crew', e: '🔧', d: '可以使用通风口在房间间穿梭。', cd: 20, uses: 99, sk: 'vent' },\n  { id: 'detective', n: '侦探', team: 'crew', e: '🕵️', d: '查验最近一名玩家是否潜伏者。每局 2 次。', cd: 25, uses: 2, sk: 'detective' },\n  { id: 'guard', n: '守卫', team: 'crew', e: '🛡️', d: '在脚下放置持续 10 秒的屏障阻挡通行。每局 2 次。', cd: 30, uses: 2, sk: 'guard' },\n  { id: 'tracker', n: '追踪者', team: 'crew', e: '📡', d: '给最近一名玩家安装追踪器 20 秒，小地图显示其位置。每局 2 次。', cd: 30, uses: 2, sk: 'tracker' },\n  { id: 'medium', n: '灵媒', team: 'crew', e: '🔮', d: '查看最近一名死者的死亡地点。每局 1 次。', cd: 0, uses: 1, sk: 'medium' },\n  { id: 'mechanic', n: '修理工', team: 'crew', e: '🛠️', d: '远程立即修复当前破坏（氧气/反应堆/陨石雨除外）。每局 2 次。', cd: 30, uses: 2, sk: 'mechanic' },\n  { id: 'scanner', n: '扫描员', team: 'crew', e: '📷', d: '扫描所在房间内所有存活玩家的阵营（显示 4 秒）。每局 2 次。', cd: 20, uses: 2, sk: 'scan' },\n  { id: 'hacker', n: '黑客', team: 'crew', e: '💻', d: '远程黑入系统，瞬间完成一个自己的任务。每局 1 次。', cd: 0, uses: 1, sk: 'hack' },\n  { id: 'mayor', n: '市长', team: 'crew', e: '🎖️', d: '被动：投票时你的 1 票算 2 票。', cd: 0, uses: 0, sk: '' },\n\n  { id: 'impostor', n: '潜伏者', team: 'imp', e: '🔪', d: '夜间猎手：击杀船员、发动破坏、穿行通风口。', cd: 25, uses: 99, sk: 'kill' },\n  { id: 'shapeshifter', n: '变形者', team: 'imp', e: '🎭', d: '变成最近一名玩家的外观 15 秒。', cd: 25, uses: 99, sk: 'shape' },\n  { id: 'janitor', n: '清扫者', team: 'imp', e: '🧹', d: '清理附近一具尸体，不留报告点。每局 3 次。', cd: 25, uses: 3, sk: 'janitor' },\n  { id: 'phantom', n: '幽灵', team: 'imp', e: '👻', d: '隐身 8 秒（隐身时无法击杀）。每局 2 次。', cd: 30, uses: 2, sk: 'phantom' },\n  { id: 'bomber', n: '爆破者', team: 'imp', e: '💣', d: '在脚下放炸弹，10 秒后炸死 1.5 格内所有船员。每局 1 次。', cd: 40, uses: 1, sk: 'bomber' },\n  { id: 'trapper', n: '布陷者', team: 'imp', e: '🪤', d: '在脚下放置持续 12 秒的陷阱，踩中的船员被定身 2 秒。每局 2 次。', cd: 20, uses: 2, sk: 'trap' },\n  { id: 'saboteur', n: '破坏专家', team: 'imp', e: '🧨', d: '被动：破坏冷却缩短一半（10 秒）。', cd: 0, uses: 0, sk: '' },\n\n  { id: 'jester', n: '小丑', team: 'neutral', e: '🃏', d: '被投票放逐即单独获胜；被击杀则失败。', cd: 0, uses: 0, sk: '' },\n  { id: 'lovers', n: '恋偶', team: 'neutral', e: '💞', d: '与另一位恋偶互知；两人存活到最后两人即共胜。', cd: 0, uses: 0, sk: '' },\n  { id: 'executioner', n: '刽子手', team: 'neutral', e: '🪓', d: '让指定目标被投票放逐即单独获胜；目标死亡则改认新目标。', cd: 0, uses: 0, sk: '' },\n  { id: 'vulture', n: '拾荒者', team: 'neutral', e: '🦴', d: '靠近尸体\"吃\"掉它，吃掉 3 具即单独获胜。', cd: 10, uses: 0, sk: 'eat' },\n  { id: 'bounty', n: '赏金猎人', team: 'neutral', e: '🎯', d: '击杀当前悬赏目标得 1 分，集满 3 分获胜。', cd: 25, uses: 99, sk: 'kill' },\n  { id: 'survivor', n: '幸存者', team: 'neutral', e: '🕊️', d: '被动：不做任务，只要活着撑到场上只剩 3 人即单独获胜。', cd: 0, uses: 0, sk: '' },\n];\nconst ROLE_BY_ID = Object.fromEntries(ROLES.map(r => [r.id, r]));\nconst TEAM_NAME = { crew: '船员', imp: '潜伏者', neutral: '中立' };\n\n/* =========================== 快捷短语 =========================== */\nconst PHRASES = {\n  crew: ['我在做任务', '我看到了', '我在[房间]', '[玩家]很可疑', '跟我来', '我在[房间]看到尸体', '别投我', '我是好人', '我怀疑[玩家]', '大家抱团', '分开找', '投票前先想想'],\n  imp: ['别信他', '是[玩家]干的', '我一直在这里', '我去下个地点', '大家分开走', '我没看到人', '他跟着我', '你想栽赃？', '快点投票', '我投[玩家]', '你撒谎', '时间不多了'],\n  neutral: ['我有发现', '别投我', '我中立', '我只想活着', '我们谈谈', '你投谁？', '跟我走', '我有情报', '相信我', '别杀我', '我是小丑', '我是恋人'],\n};\nconst EMOJI = ['😂', '😅', '😱', '🤔', '😡', '👍', '👀', '💀', '🫡', '🤫', '🎯', '❓'];\n\n/* =========================== 24 个任务小游戏 =========================== */\nconst TASK_NAMES = ['接线修复', '能源校准', '引擎校准', '拆弹', '数据传输', '扫描条码', '记忆芯片', '舱门密码', '滤网清洁', '反应堆稳定', '转向舵', '医疗注射', '卫星天线', '信号解密', '排水泵', '温度调节', '激光对焦', '节奏点拍', '方向记忆', '数字解码', '打地鼠', '重力平衡', '弹药装填', '信号塔'];\nconst TASK_HINT = ['按颜色把两列线头连起来', '把 3 条滑块拖进绿色区间并保持 1 秒', '3 个指针依次停进绿色区', '记住闪烁顺序再按颜色点出', '按住上传按钮直到 100%', '拖动扫描框对准绿色区域并保持 2 秒', '记住 5 个符号的顺序', '记住 4 位密码再输入', '按住海绵把 3 块污渍擦干净', '在指针位于中央绿区时按住按钮 3 秒', '把舵盘转到绿色角度并保持 1 秒', '充能条进入绿区时点击，共 3 次', '拖动天线对准信号最强的方向', '按顺序点出目标单词', '快速连点把水位压到安全线以下', '用 +/− 把温度调到目标值 ±1', '拖动 3 条光束对准中心的靶点', '圆环缩到绿区时点一下，共 5 次', '记住 4 个方向键的顺序再复现', '算出结果，从 3 个选项里选对', '10 秒内点掉 6 只蹦出来的小怪物', '按左右键让小球稳在中心 2 秒', '按 1→5 的顺序快速装填弹匣', '拖动滑块把信号调到 3 个目标点'];\n\n/* =========================== 6 张地图 =========================== */\nconst MAP_DEFS = [\n  {\n    id: 'ship', name: '星舰 · 远航号', desc: '深空探索舰，12 个舱室，结构紧凑，适合新手。', w: 60, h: 36, spawn: 6, emergency: 6, reactor: 9, o2: 8, elec: 7, comms: 3, env: null,\n    rooms: [\n      ['舰桥', 3, 2, 10, 7, '#2a4d8f'], ['医务室', 16, 2, 10, 6, '#1f7a8c'], ['引擎室', 30, 2, 12, 8, '#5b3fa8'], ['通讯室', 45, 3, 9, 7, '#2360a8'],\n      ['保安室', 3, 13, 10, 6, '#3a5aa8'], ['寝室', 36, 13, 10, 6, '#6a4bb8'], ['食堂', 20, 13, 13, 10, '#1f6f9f'], ['电力室', 3, 23, 10, 8, '#4a4fa8'],\n      ['氧气室', 38, 22, 11, 7, '#1f8a8c'], ['反应堆', 51, 13, 7, 15, '#8a3fa8'], ['储藏室', 20, 26, 13, 7, '#3a5f9f'], ['下层走廊', 16, 33, 36, 3, '#2a3f7a'],\n    ],\n    corr: [[10, 5, 9, 4], [24, 4, 8, 3], [40, 5, 7, 3], [5, 8, 3, 6], [12, 15, 9, 3], [23, 8, 3, 6], [35, 9, 3, 5], [32, 15, 5, 3],\n      [45, 16, 7, 3], [24, 22, 3, 5], [32, 20, 7, 3], [32, 28, 7, 3], [26, 32, 3, 4], [12, 30, 5, 4], [41, 28, 4, 6], [47, 25, 5, 3], [5, 18, 3, 6]],\n    vents: [[2, 1, 4, 7], [6, 10, 5], [9, 8, 3]],\n    cams: [6, 2, 8, 11], open: [],\n  },\n  {\n    id: 'station', name: '轨道空间站 · 天枢站', desc: '环形空间站，13 个舱段；偶发重力波动，全员变慢。', w: 66, h: 40, spawn: 9, emergency: 9, reactor: 11, o2: 1, elec: 4, comms: 7,\n    env: { id: 'gravity', n: '重力波动', every: 42, dur: 9, desc: '重力波动：全员移动变慢、镜头抖动' },\n    rooms: [\n      ['观景台', 3, 2, 12, 9, '#2a4d9f'], ['植物园', 19, 2, 12, 9, '#1f8a6c'], ['停机坪', 35, 2, 12, 9, '#5b3fa8'], ['实验室', 51, 2, 12, 9, '#2360a8'],\n      ['维修井', 3, 15, 12, 10, '#3a5aa8'], ['中央枢纽', 19, 15, 10, 10, '#1f6f9f'], ['医务站', 33, 15, 9, 10, '#1f7a8c'], ['控制中心', 45, 15, 9, 10, '#4a4fa8'],\n      ['仓库', 57, 15, 7, 10, '#3a5f9f'], ['气闸舱', 3, 29, 12, 9, '#6a4bb8'], ['餐厅', 19, 29, 12, 9, '#1f6f9f'], ['宿舍', 35, 29, 12, 9, '#6a4bb8'], ['反应堆', 51, 29, 12, 9, '#8a3fa8'],\n    ],\n    corr: [[8, 10, 3, 6], [8, 24, 3, 6], [24, 10, 3, 6], [24, 24, 3, 6], [39, 10, 4, 6], [39, 24, 4, 6], [57, 10, 3, 6], [57, 24, 3, 6],\n      [49, 10, 3, 6], [47, 24, 3, 6], [14, 19, 6, 3], [28, 19, 6, 3], [41, 19, 5, 3], [53, 19, 5, 3]],\n    vents: [[4, 5, 6], [1, 10], [2, 7, 11], [3, 8, 12]],\n    cams: [5, 10, 11, 1, 12], open: [],\n  },\n  {\n    id: 'planet', name: '外星球基地 · 希望陨坑', desc: '半露天基地，12 个区域；沙尘暴来时视野骤降。', w: 64, h: 40, spawn: 0, emergency: 0, reactor: 4, o2: 9, elec: 10, comms: 3,\n    env: { id: 'sandstorm', n: '沙尘暴', every: 40, dur: 10, desc: '沙尘暴：视野下降 2 格' },\n    rooms: [\n      ['着陆区', 22, 14, 14, 10, '#1f6f9f'], ['指挥舱', 3, 2, 12, 9, '#2a4d9f'], ['太阳能阵列', 20, 2, 13, 8, '#5b3fa8'], ['雷达塔', 38, 2, 10, 8, '#2360a8'],\n      ['护盾发生器', 52, 2, 9, 8, '#8a3fa8'], ['医疗舱', 3, 15, 11, 8, '#1f7a8c'], ['地堡', 3, 28, 11, 8, '#3a5aa8'], ['车库', 52, 15, 9, 8, '#3a5f9f'],\n      ['仓库', 50, 28, 11, 8, '#4a4fa8'], ['水培中心', 17, 28, 12, 8, '#1f8a6c'], ['矿洞', 34, 28, 12, 8, '#6a4bb8'], ['陨坑广场', 39, 15, 10, 10, '#4a5ab8'],\n    ],\n    corr: [[14, 5, 7, 3], [32, 4, 7, 3], [47, 4, 6, 3], [7, 10, 3, 6], [7, 22, 3, 7], [13, 17, 10, 3], [35, 18, 5, 3], [48, 9, 5, 7],\n      [54, 9, 3, 7], [54, 22, 3, 7], [46, 30, 5, 3], [29, 30, 6, 3], [14, 30, 4, 3], [24, 23, 3, 6], [41, 24, 3, 5], [26, 10, 3, 5], [42, 10, 3, 6]],\n    vents: [[1, 5, 6], [3, 4, 7], [8, 9, 10]],\n    cams: [0, 1, 3, 7, 8], open: [2, 11],\n  },\n  {\n    id: 'ice', name: '冰雪科考站 · 霜冻站', desc: '极地冰原上的科考站，12 个舱室；暴风雪会遮蔽视野。', w: 64, h: 40, spawn: 0, emergency: 0, reactor: 11, o2: 4, elec: 1, comms: 2,\n    env: { id: 'blizzard', n: '暴风雪', every: 45, dur: 10, desc: '暴风雪：视野下降 1.5 格、移动变慢' },\n    rooms: [\n      ['冰原码头', 3, 2, 11, 8, '#2f7fb8'], ['供暖室', 17, 2, 10, 8, '#3f8fc0'], ['冰芯实验室', 30, 2, 12, 8, '#2a6fb0'], ['医疗站', 45, 2, 12, 8, '#3a95b8'],\n      ['储存库', 3, 14, 10, 9, '#2a5f9f'], ['中央冰厅', 17, 14, 11, 11, '#3a8bc8'], ['冰洞', 32, 14, 10, 9, '#255a94'], ['观测塔', 46, 14, 11, 9, '#2f7fb8'],\n      ['雪橇库', 3, 28, 12, 9, '#2f6fa8'], ['食堂', 18, 28, 11, 9, '#3585b8'], ['宿舍', 33, 28, 11, 9, '#2a6aa0'], ['反应堆', 48, 28, 12, 9, '#5a5fc0'],\n    ],\n    corr: [[7, 10, 3, 4], [21, 10, 3, 4], [35, 10, 3, 4], [50, 10, 3, 4], [13, 5, 4, 3], [26, 5, 4, 3], [41, 5, 4, 3],\n      [12, 18, 5, 3], [27, 18, 5, 3], [41, 18, 5, 3], [14, 32, 4, 3], [28, 32, 5, 3], [43, 32, 5, 3],\n      [7, 23, 3, 5], [22, 24, 3, 4], [37, 23, 3, 5], [52, 23, 3, 5]],\n    vents: [[0, 4, 8], [2, 6, 9], [3, 7, 10]],\n    cams: [0, 5, 7, 8, 11], open: [0, 4, 8],\n  },\n  {\n    id: 'lava', name: '熔岩采矿场 · 赤焰矿场', desc: '火山脚下的采矿场，12 个作业区；熔岩喷发时又慢又晃。', w: 66, h: 40, spawn: 0, emergency: 0, reactor: 10, o2: 11, elec: 1, comms: 3,\n    env: { id: 'eruption', n: '熔岩喷发', every: 40, dur: 9, desc: '熔岩喷发：移动变慢、警报闪烁' },\n    rooms: [\n      ['采矿平台', 3, 2, 12, 8, '#a3542e'], ['熔炉车间', 18, 2, 11, 8, '#c25a2a'], ['冷却塔', 32, 2, 11, 8, '#8a4a3a'], ['矿石仓', 46, 2, 12, 8, '#a86a35'],\n      ['钻探井', 3, 14, 11, 9, '#8a4b2f'], ['中央熔厅', 17, 14, 12, 10, '#b8552c'], ['精炼厂', 32, 14, 11, 9, '#9a522e'], ['装卸码头', 46, 14, 12, 9, '#a35f35'],\n      ['矿工宿舍', 3, 28, 12, 9, '#8a4a3a'], ['医疗舱', 18, 28, 11, 9, '#a3542e'], ['反应堆', 32, 28, 11, 9, '#c0442a'], ['通风井', 46, 28, 12, 9, '#7a4a3f'],\n    ],\n    corr: [[15, 5, 3, 3], [29, 5, 3, 3], [43, 5, 3, 3], [14, 18, 3, 3], [29, 18, 3, 3], [43, 18, 3, 3], [15, 32, 3, 3], [29, 32, 3, 3], [43, 32, 3, 3],\n      [8, 10, 3, 4], [22, 10, 3, 4], [37, 10, 3, 4], [51, 10, 3, 4], [8, 23, 3, 5], [22, 24, 3, 4], [37, 23, 3, 5], [51, 23, 3, 5]],\n    vents: [[0, 4, 8], [1, 5, 9], [2, 6, 10]],\n    cams: [0, 1, 3, 5, 7, 10], open: [],\n  },\n  {\n    id: 'sea', name: '海底基地 · 幽蓝海沟', desc: '万米深海下的科研基地，12 个舱室；海水倒灌时行动迟缓。', w: 64, h: 40, spawn: 0, emergency: 0, reactor: 10, o2: 2, elec: 1, comms: 3,\n    env: { id: 'flood', n: '海水倒灌', every: 44, dur: 9, desc: '海水倒灌：所在房间移动变慢、视野下降' },\n    rooms: [\n      ['潜艇坞', 3, 2, 12, 8, '#1f6f8b'], ['实验室', 18, 2, 11, 8, '#2a7fa8'], ['氧气厂', 32, 2, 11, 8, '#1f8a9c'], ['声呐室', 46, 2, 12, 8, '#2a6f9f'],\n      ['观景廊', 3, 14, 11, 9, '#1f5f99'], ['中央枢纽', 17, 14, 12, 10, '#2a8ab8'], ['生物站', 32, 14, 11, 9, '#1f7a94'], ['仓库', 46, 14, 12, 9, '#2a6f9f'],\n      ['宿舍', 3, 28, 12, 9, '#255a94'], ['食堂', 18, 28, 11, 9, '#2a78a8'], ['动力舱', 32, 28, 11, 9, '#3a5fc0'], ['逃生舱', 46, 28, 12, 9, '#1f6f8b'],\n    ],\n    corr: [[15, 5, 3, 3], [29, 5, 3, 3], [43, 5, 3, 3], [14, 18, 3, 3], [29, 18, 3, 3], [43, 18, 3, 3], [15, 32, 3, 3], [29, 32, 3, 3], [43, 32, 3, 3],\n      [8, 10, 3, 4], [22, 10, 3, 4], [37, 10, 3, 4], [51, 10, 3, 4], [8, 23, 3, 5], [22, 24, 3, 4], [37, 23, 3, 5], [51, 23, 3, 5]],\n    vents: [[0, 4, 8], [1, 5, 9], [2, 6, 10]],\n    cams: [0, 1, 3, 5, 7, 10], open: [],\n  },\n];\n\n/* 把地图定义编译为运行数据（网格 / 任务点 / 通风口 / 特殊点 / 摄像头 / 出生点） */\nfunction buildMap(def) {\n  const W = def.w, H = def.h, grid = new Uint8Array(W * H);\n  const rooms = def.rooms.map((r, i) => ({ i, n: r[0], x: r[1], y: r[2], w: r[3], h: r[4], c: r[5] }));\n  const all = rooms.map(r => [r.x, r.y, r.w, r.h]).concat(def.corr);\n  for (const [x, y, w, h] of all) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < W && j < H) grid[j * W + i] = 1;\n  const roomAt = (x, y) => { for (const r of rooms) if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r.i; return -1; };\n  const tasks = [];\n  for (const r of rooms) {\n    const pts = [[r.x + 1.5, r.y + 1.5]];\n    if (r.w >= 9 && r.h >= 7) pts.push([r.x + r.w - 1.5, r.y + r.h - 1.5]);\n    for (const [x, y] of pts) tasks.push({ i: tasks.length, room: r.i, x, y, type: tasks.length % 24 });\n  }\n  const vents = [];\n  (def.vents || []).forEach((grp, gi) => grp.forEach((ri2, k) => {\n    const r = rooms[ri2];\n    vents.push({ i: vents.length, group: gi, room: ri2, x: r.x + (k % 2 ? r.w - 1.4 : 1.4), y: r.y + (k % 2 ? 1.4 : r.h - 1.4) });\n  }));\n  const ctr = ri2 => [rooms[ri2].x + rooms[ri2].w / 2, rooms[ri2].y + rooms[ri2].h / 2];\n  const two = ri2 => { const r = rooms[ri2]; return [[r.x + 1.8, r.y + r.h / 2], [r.x + r.w - 1.8, r.y + r.h / 2]]; };\n  const special = { emergency: ctr(def.emergency), reactor: two(def.reactor), o2: two(def.o2), elec: ctr(def.elec), comms: ctr(def.comms) };\n  const cams = (def.cams || []).map(ri2 => ({ room: ri2, x: rooms[ri2].x + rooms[ri2].w - 1.2, y: rooms[ri2].y + 1.2 }));\n  const [sx, sy] = ctr(def.spawn); const spawn = [];\n  for (let i = 0; i < 15; i++) { const a = i / 15 * Math.PI * 2; spawn.push([Math.max(rooms[def.spawn].x + 1.2, Math.min(rooms[def.spawn].x + rooms[def.spawn].w - 1.2, sx + Math.cos(a) * 2.6)), Math.max(rooms[def.spawn].y + 1.2, Math.min(rooms[def.spawn].y + rooms[def.spawn].h - 1.2, sy + Math.sin(a) * 2.2))]); }\n  return { ...def, W, H, grid, rooms, roomAt, tasks, vents, special, cams, spawn, camRoom: def.cams || [] };\n}\nconst MAPS = MAP_DEFS.map(buildMap);\n\n/* =========================== 段位（青铜 → 王者） =========================== */\nconst RANKS = [\n  { n: '青铜', min: 0, c: '#C08A5A', e: '🥉' }, { n: '白银', min: 60, c: '#C8D6E5', e: '🥈' }, { n: '黄金', min: 150, c: '#FFD23F', e: '🥇' },\n  { n: '铂金', min: 300, c: '#4FE3C1', e: '💠' }, { n: '钻石', min: 500, c: '#5FC8FF', e: '💎' }, { n: '大师', min: 800, c: '#C56BFF', e: '👑' },\n  { n: '王者', min: 1200, c: '#FF4D9E', e: '🏆' },\n];\nfunction rankOf(pts) { let r = RANKS[0]; for (const k of RANKS) if (pts >= k.min) r = k; return r; }\n\n/* =========================== 5 种玩法 =========================== */\nconst MODES = [\n  { id: 'classic', n: '经典模式', e: '🚀', c: '#2FF3FF', min: 4, max: 20, d: '做任务、找内鬼、开会投票。4–20 人。' },\n  { id: 'hide', n: '躲猫猫', e: '📦', c: '#FFE14A', min: 4, max: 10, d: '躲藏方变成箱子、沙发、盆栽……抓捕方限时全部找出！' },\n  { id: 'duel', n: '2v2 双内鬼', e: '⚔️', c: '#FF6FD0', min: 4, max: 6, d: '人少节奏快：2 名潜伏者 vs 少数船员，3 个任务定胜负。' },\n  { id: 'chaos', n: '混乱大乱斗', e: '💥', c: '#FF9A2E', min: 8, max: 20, d: '内鬼多、冷却短、会议快，一局 3 分钟笑到停不下来。' },\n  { id: 'lovers', n: '情侣大逃杀', e: '💞', c: '#FF5FA2', min: 4, max: 12, d: '全员成双成对，每对都能出刀——活到最后的一对获胜。' },\n];\nconst MODE_BY_ID = Object.fromEntries(MODES.map(m => [m.id, m]));\n/* 躲猫猫可变的物件 */\nconst PROPS = ['📦', '🪑', '🛋️', '🪴', '🧊', '🗄️', '🛢️', '📺'];\n\n/* =========================== 成就（75 + 新增） =========================== */\nconst ACH_DEFS = [];\n(function () {\n  const A = (id, n, d, k, t, r) => ACH_DEFS.push({ id, n, d, k, t: t || 1, r: r || 50 });\n  A('first_game', '初次启航', '完成 1 局游戏', 'games', 1, 50); A('games10', '渐入佳境', '完成 10 局游戏', 'games', 10, 80);\n  A('games50', '深空老兵', '完成 50 局游戏', 'games', 50, 200); A('games200', '星际传奇', '完成 200 局游戏', 'games', 200, 500);\n  A('win1', '首胜', '赢得第 1 场胜利', 'wins', 1, 80); A('win10', '常胜将军', '累计胜利 10 场', 'wins', 10, 150);\n  A('win50', '舰队之盾', '累计胜利 50 场', 'wins', 50, 300); A('win100', '百战百胜', '累计胜利 100 场', 'wins', 100, 600);\n  A('mvp1', '闪耀时刻', '获得 1 次 MVP', 'mvp', 1, 60); A('mvp5', '全场焦点', '获得 5 次 MVP', 'mvp', 5, 120); A('mvp20', '传奇之星', '获得 20 次 MVP', 'mvp', 20, 400);\n  A('kill1', '初次出手', '累计击杀 1 人', 'kills', 1, 60); A('kill10', '冷血猎手', '累计击杀 10 人', 'kills', 10, 150);\n  A('kill50', '暗影主宰', '累计击杀 50 人', 'kills', 50, 300); A('kill200', '恐惧化身', '累计击杀 200 人', 'kills', 200, 600);\n  A('task10', '小小帮手', '累计完成 10 个任务', 'tasks', 10, 50); A('task100', '勤劳船员', '累计完成 100 个任务', 'tasks', 100, 150);\n  A('task500', '任务达人', '累计完成 500 个任务', 'tasks', 500, 300); A('task2000', '永动机', '累计完成 2000 个任务', 'tasks', 2000, 600);\n  A('vote1', '明察秋毫', '正确投票 1 次', 'votesRight', 1, 50); A('vote10', '逻辑大师', '正确投票 10 次', 'votesRight', 10, 120);\n  A('vote50', '人形测谎仪', '正确投票 50 次', 'votesRight', 50, 300); A('vote200', '审判者', '正确投票 200 次', 'votesRight', 200, 600);\n  A('streak3', '势如破竹', '3 连胜', 'bestStreak', 3, 80); A('streak5', '五连绝世', '5 连胜', 'bestStreak', 5, 150); A('streak10', '不可阻挡', '10 连胜', 'bestStreak', 10, 400);\n  ROLES.forEach(r => A('win_' + r.id, r.n + '之王', '用「' + r.n + '」获得胜利', 'winRole_' + r.id, 1, 80));\n  A('hat1', '第一顶帽子', '购买 1 顶帽子', 'boughtHat', 1, 40); A('hat5', '帽子收藏家', '购买 5 顶帽子', 'boughtHat', 5, 100);\n  A('hat10', '时尚达人', '购买 10 顶帽子', 'boughtHat', 10, 200); A('hat24', '帽子博物馆', '累计购买 24 件帽子类商品', 'boughtHat', 24, 500);\n  A('pet1', '第一只宠物', '购买 1 只宠物', 'boughtPet', 1, 40); A('pet5', '宠物乐园', '购买 5 只宠物', 'boughtPet', 5, 100); A('pet12', '宠物王国', '累计购买 12 件宠物类商品', 'boughtPet', 12, 500);\n  A('shop1', '第一次购物', '在商店购买 1 件商品', 'boughtAny', 1, 30); A('shop20', '购物狂', '在商店累计购买 20 件商品', 'boughtAny', 20, 150);\n  A('friend1', '交个朋友', '添加 1 位好友', 'friends', 1, 50); A('chat10', '话匣子', '发送 10 条消息', 'chats', 10, 50);\n  A('chat100', '社交名流', '发送 100 条消息', 'chats', 100, 150);\n  A('tutorial', '教程毕业', '完成新手教程', 'tutorial', 1, 100);\n  A('triple', '帽子戏法', '单局击杀 3 人', 'maxKillsGame', 3, 150);\n  A('nodie', '毫发无伤', '零死亡获得胜利', 'noDieWin', 1, 100);\n  A('speed', '闪电战', '在 5 分钟内获得胜利', 'fastWin', 1, 150);\n  A('level5', '小有成就', '账号等级达到 5 级', 'level', 5, 80); A('level20', '资深乘员', '账号等级达到 20 级', 'level', 20, 200); A('level50', '舰队元老', '账号等级达到 50 级', 'level', 50, 500);\n  A('coins1', '第一桶金', '累计获得 500 金币', 'coinsEarned', 500, 50); A('coins2', '小富即安', '累计获得 5000 金币', 'coinsEarned', 5000, 200);\n  A('fix1', '抢修队', '修复 1 次破坏', 'fixes', 1, 50); A('fix20', '救火队长', '修复 20 次破坏', 'fixes', 20, 200);\n  A('report1', '吹哨人', '报告 1 具尸体', 'reports', 1, 50); A('report20', '目击者', '报告 20 具尸体', 'reports', 20, 200);\n  A('jester1', '滑稽之王', '作为小丑被放逐并获胜', 'jesterWin', 1, 120);\n  A('lover1', '生死相随', '作为恋偶获得胜利', 'loverWin', 1, 120);\n  A('bounty1', '赏金到手', '作为赏金猎人获得胜利', 'bountyWin', 1, 120);\n  A('vulture1', '清道夫', '作为拾荒者获得胜利', 'vultureWin', 1, 120);\n  A('exec1', '借刀杀人', '作为刽子手获得胜利', 'execWin', 1, 120);\n  A('mode_hide', '捉迷藏大师', '在躲猫猫模式中获胜', 'winMode_hide', 1, 120);\n  A('mode_duel', '双鬼拍门', '在 2v2 双内鬼模式中获胜', 'winMode_duel', 1, 120);\n  A('mode_chaos', '乱斗之王', '在混乱大乱斗中获胜', 'winMode_chaos', 1, 120);\n  A('mode_lovers', '天生一对', '在情侣大逃杀中获胜', 'winMode_lovers', 1, 120);\n  A('rank_gold', '黄金段位', '段位达到黄金', 'rankPts', 150, 120);\n  A('rank_diamond', '钻石段位', '段位达到钻石', 'rankPts', 500, 240);\n})();\n\n/* =========================== 每日 / 每周任务模板 =========================== */\nconst DAILY_TEMPLATES = [\n  { id: 'd1', n: '完成 5 个任务', k: 'tasks', t: 5, r: 40 }, { id: 'd2', n: '完成 1 局游戏', k: 'games', t: 1, r: 40 },\n  { id: 'd3', n: '赢得 1 场胜利', k: 'wins', t: 1, r: 60 }, { id: 'd4', n: '正确投票 1 次', k: 'votesRight', t: 1, r: 40 },\n  { id: 'd5', n: '修复 1 次破坏', k: 'fixes', t: 1, r: 40 }, { id: 'd6', n: '击杀 1 名玩家（潜伏者）', k: 'kills', t: 1, r: 50 },\n  { id: 'd7', n: '报告 1 具尸体', k: 'reports', t: 1, r: 40 }, { id: 'd8', n: '发送 3 条消息', k: 'chats', t: 3, r: 30 },\n];\nconst WEEKLY_TEMPLATES = [\n  { id: 'w1', n: '赢得 5 场胜利', k: 'wins', t: 5, r: 200 }, { id: 'w2', n: '完成 30 个任务', k: 'tasks', t: 30, r: 200 },\n  { id: 'w3', n: '获得 3 次 MVP', k: 'mvp', t: 3, r: 250 }, { id: 'w4', n: '完成 10 局游戏', k: 'games', t: 10, r: 200 },\n];\n\n/* 聊天大厅屏蔽词（本地过滤用） */\nconst BAD_WORDS = ['傻逼', '操你', '草泥马', '他妈', '尼玛', '色情', '赌博', '加微信', '加V', '刷单', '代练', '外挂', '木马'];\nfunction cleanChat(t) { let s = String(t || '').slice(0, 100); for (const w of BAD_WORDS) s = s.split(w).join('***'); return s; }";
const D = new Function(dataSrc + '\nreturn { MAPS, CFG, COLORS, ROLES, ROLE_BY_ID };')();
const MAPS = D.MAPS, CFG = D.CFG, COLORS = D.COLORS, ROLE_BY_ID = D.ROLE_BY_ID;

/* ---------------------------- 数据层 ---------------------------- */
let DB = { users: [], sessions: {}, announcements: [], reports: [], messages: [], friendships: [], seq: 1, nextId: 1, gamesToday: { date: '', n: 0 } };
try { if (fs.existsSync(DATA_FILE)) Object.assign(DB, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (e) { console.error('[db] 读取 data.json 失败，使用空库', e.message); }
let saveTimer = null;
function saveDB() { if (saveTimer) return; saveTimer = setTimeout(() => { saveTimer = null; try { fs.writeFileSync(DATA_FILE + '.tmp', JSON.stringify(DB)); fs.renameSync(DATA_FILE + '.tmp', DATA_FILE); } catch (e) { console.error('[db] 保存失败', e.message); } }, 300); }
function uid() { return DB.nextId++; }
function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function levelFromExp(exp) { let l = 1; while (l < 99 && exp >= 50 * l * (l + 1)) l++; return l; }
function hashPass(pass, salt) { return crypto.scryptSync(String(pass), String(salt), 32).toString('hex'); }
function pubUser(u) {
  const lv = levelFromExp(u.exp || 0);
  return { id: u.id, name: u.name, level: lv, exp: u.exp || 0, coins: u.coins || 0, wins: u.wins || 0, games: u.games || 0, mvp: u.mvp || 0, streak: u.streak || 0, bestStreak: u.bestStreak || 0, impWins: u.impWins || 0, neuWins: u.neuWins || 0, rankPts: u.rankPts || 0, isAdmin: !!u.isAdmin, color: u.color || '#5ad1ff', banned: !!(u.bannedUntil && u.bannedUntil > Date.now()) };
}
function findUserByName(name) { const k = String(name || '').trim().toLowerCase(); return DB.users.find(u => u.name.toLowerCase() === k); }
function findUserById(id) { return DB.users.find(u => u.id === +id); }
function newSession(u) { const token = crypto.randomBytes(24).toString('hex'); DB.sessions[token] = { uid: u.id, exp: Date.now() + 7 * 86400e3 }; saveDB(); return token; }
function userByToken(token) { const s = DB.sessions[token]; if (!s) return null; if (s.exp < Date.now()) { delete DB.sessions[token]; return null; } return findUserById(s.uid); }
setInterval(() => { const now = Date.now(); for (const t in DB.sessions) if (DB.sessions[t].exp < now) delete DB.sessions[t]; }, 3600e3).unref?.();

/* ---------------------------- 反爬 / 限流 ---------------------------- */
const BAD_UA = /(curl|wget|python-requests|python-urllib|aiohttp|httpx|scrapy|go-http-client|java\/|okhttp|libwww|httpie|postmanruntime|insomnia|node-fetch|undici|axios|sqlmap|nikto|nmap|masscan|zgrab|dirbuster|gobuster|bot\b|crawler|spider|slurp|^$|lighthouse)/i;
const HONEYPOT = ['/wp-admin', '/wp-login.php', '/wp-content', '/phpmyadmin', '/phpMyAdmin', '/.env', '/.git', '/backup.zip', '/db.sql', '/config.php', '/xmlrpc.php', '/admin.php', '/server-status', '/actuator', '/shell.php', '/vendor/phpunit'];
const ipHits = new Map();   // ip -> {n, t, strikes, bannedUntil}
const loginFails = new Map(); // key -> {n, t, lockUntil}
const msgRate = new Map();   // userKey -> {n, t}
const connsIp = new Map();   // ip -> count
const MAX_CONN_IP = Math.max(1, +(process.env.MAX_CONN_IP || 8));

function ipOf(req) { return String((req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown'); }
function ipState(ip) { let s = ipHits.get(ip); if (!s) { s = { n: 0, t: Date.now(), strikes: 0, bannedUntil: 0 }; ipHits.set(ip, s); } return s; }
function isIpBanned(ip) { const s = ipHits.get(ip); return !!(s && s.bannedUntil > Date.now()); }
const rateBuckets = new Map(); // ip|bucket -> {n, t}
function rateOk(ip, limit, windowMs, bucket) {
  const key = ip + '|' + (bucket || 'api'); let s = rateBuckets.get(key); const now = Date.now();
  if (!s || now - s.t > windowMs) { s = { n: 0, t: now }; rateBuckets.set(key, s); }
  s.n++;
  if (rateBuckets.size > 8000) for (const [k, v] of rateBuckets) if (now - v.t > 600e3) rateBuckets.delete(k);
  return s.n <= limit;
}
function honeypotStrike(ip) { const s = ipState(ip); s.strikes++; if (s.strikes >= 3) s.bannedUntil = Date.now() + 10 * 60e3; }
function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin'); res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
}
function sendJson(res, code, obj, extra) { const body = JSON.stringify(obj); res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra || {})); res.end(body); }

/* ---------------------------- HTTP ---------------------------- */
function readBody(req, limit = 65536) {
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', c => { n += c.length; if (n > limit) { reject(new Error('body too large')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(new Error('bad json')); } });
    req.on('error', () => reject(new Error('net')));
  });
}
function authOf(req) { const h = String(req.headers['authorization'] || ''); const t = h.startsWith('Bearer ') ? h.slice(7) : ''; return t ? userByToken(t) : null; }

const server = http.createServer(async (req, res) => {
  setSecurityHeaders(res);
  const ip = ipOf(req);
  const u = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(u.pathname);
  // 1) 蜜罐路径 → 记违规，3 次封禁 10 分钟
  if (HONEYPOT.some(h => p === h || p.startsWith(h + '/'))) { honeypotStrike(ip); return sendJson(res, 403, { ok: false, error: 'Forbidden' }); }
  if (isIpBanned(ip)) return sendJson(res, 403, { ok: false, error: 'Forbidden' });
  // 2) UA 过滤（脚本/爬虫）
  const ua = String(req.headers['user-agent'] || '');
  if (BAD_UA.test(ua)) return sendJson(res, 403, { ok: false, error: 'Forbidden' });
  // 3) 限流
  if (p.startsWith('/api/')) { if (!rateOk(ip, 240, 60e3, 'api')) return sendJson(res, 429, { ok: false, error: '请求过于频繁，请稍后再试' }, { 'Retry-After': '30' }); }
  else if (!rateOk(ip, 600, 60e3, 'static')) return sendJson(res, 429, { ok: false, error: 'Too Many Requests' }, { 'Retry-After': '30' });

  try {
    /* ---------- 静态资源 ---------- */
    if (req.method === 'GET' && (p === '/' || p === '/index.html' || p === '/星海狼人杀.html')) {
      const html = fs.readFileSync(HTML_FILE);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(html);
    }
    if (req.method === 'GET' && p === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('User-agent: *\nDisallow: /\nAllow: /robots.txt\n'); }
    if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
    if (!p.startsWith('/api/')) {
      if (/\.\.|\/etc\/|\/proc\/|\/\.\.|%2e/i.test(req.url)) { honeypotStrike(ip); return sendJson(res, 400, { ok: false, error: 'Bad Request' }); }
      return sendJson(res, 404, { ok: false, error: 'Not Found' });
    }

    /* ---------- API ---------- */
    const m = req.method, route = p.replace(/^\/api/, '');
    if (route === '/ping' && m === 'GET') return sendJson(res, 200, { ok: true, pong: true, app: '星海狼人杀', v: '2.0.0', t: Date.now() });
    // 反跨站：仅接受同站请求 + JSON 请求体
    const site = String(req.headers['sec-fetch-site'] || '');
    if (site && site !== 'same-origin' && site !== 'same-site' && site !== 'none') return sendJson(res, 403, { ok: false, error: 'Forbidden' });
    if (m === 'POST' && !/application\/json/i.test(String(req.headers['content-type'] || ''))) return sendJson(res, 415, { ok: false, error: '仅接受 application/json 请求' });
    const user = authOf(req);

    // ---- 账号 ----
    if (m === 'POST' && route === '/register') {
      if (!rateOk(ip, +(process.env.REG_LIMIT || 10), 60e3, 'reg')) return sendJson(res, 429, { ok: false, error: '注册太频繁，请稍后再试' });
      const b = await readBody(req);
      const name = String(b.name || '').trim(), pass = String(b.pass || '');
      if (!/^[\u4e00-\u9fa5A-Za-z0-9_·]{2,16}$/.test(name)) return sendJson(res, 400, { ok: false, error: '用户名需 2–16 位，仅支持中英文、数字、下划线' });
      if (pass.length < 6 || pass.length > 32) return sendJson(res, 400, { ok: false, error: '密码需 6–32 位' });
      if (findUserByName(name)) return sendJson(res, 409, { ok: false, error: '该用户名已被注册' });
      const salt = crypto.randomBytes(8).toString('hex');
      const nu = { id: uid(), name, salt, hash: hashPass(pass, salt), q: String(b.q || '').slice(0, 30), a: String(b.a || '').slice(0, 30), exp: 0, coins: 100, wins: 0, games: 0, mvp: 0, impWins: 0, neuWins: 0, streak: 0, bestStreak: 0, color: COLORS[DB.users.length % COLORS.length].c, isAdmin: DB.users.length === 0 || (ADMIN_NAME && name === ADMIN_NAME), created: Date.now(), lastSeen: Date.now() };
      DB.users.push(nu); const token = newSession(nu);
      console.log('[auth] 新玩家注册：' + name + '（' + ip + '）');
      return sendJson(res, 200, { ok: true, token, user: pubUser(nu), announcements: announcementsList() });
    }
    if (m === 'POST' && route === '/login') {
      const b = await readBody(req);
      const name = String(b.name || '').trim(), pass = String(b.pass || '');
      const key = ip + '|' + name.toLowerCase(), L = loginFails.get(key) || { n: 0, t: Date.now(), lockUntil: 0 };
      if (L.lockUntil > Date.now()) return sendJson(res, 429, { ok: false, error: '密码错误次数过多，请 10 分钟后再试' });
      const uu = findUserByName(name);
      if (!uu || uu.hash !== hashPass(pass, uu.salt)) {
        if (Date.now() - L.t > 10 * 60e3) { L.n = 0; L.t = Date.now(); }
        L.n++; if (L.n >= 8) L.lockUntil = Date.now() + 10 * 60e3; loginFails.set(key, L);
        return sendJson(res, 401, { ok: false, error: '用户名或密码错误' });
      }
      if (uu.bannedUntil && uu.bannedUntil > Date.now()) return sendJson(res, 403, { ok: false, error: '账号封禁中，预计解封时间：' + new Date(uu.bannedUntil).toLocaleString('zh-CN') });
      loginFails.delete(key); uu.lastSeen = Date.now(); const token = newSession(uu);
      return sendJson(res, 200, { ok: true, token, user: pubUser(uu), announcements: announcementsList() });
    }
    if (m === 'GET' && route === '/me') {
      if (!user) return sendJson(res, 401, { ok: false, error: '未登录或登录已过期' });
      return sendJson(res, 200, { ok: true, token: (String(req.headers['authorization'] || '').slice(7)), user: pubUser(user), announcements: announcementsList() });
    }
    if (m === 'POST' && route === '/sync') {
      if (!user) return sendJson(res, 401, { ok: false, error: '未登录' });
      const b = await readBody(req);
      const exp = Math.max(0, Math.min(1e9, +b.exp || 0)), coins = Math.max(0, Math.min(1e9, +b.coins || 0));
      if (exp > (user.exp || 0)) user.exp = exp;
      if (coins > (user.coins || 0)) user.coins = coins;
      const rp = Math.max(0, Math.min(9999, +b.rankPts || 0)); if (rp > (user.rankPts || 0)) user.rankPts = rp;
      user.level = levelFromExp(user.exp); saveDB();
      return sendJson(res, 200, { ok: true, user: pubUser(user) });
    }
    if (m === 'GET' && route === '/announcements') return sendJson(res, 200, { ok: true, list: announcementsList() });
    if (m === 'GET' && route === '/leaderboard') {
      const tab = u.searchParams.get('tab') || 'score';
      const val = x => {
        const g = x.games || 0, w = x.wins || 0;
        switch (tab) { case 'wins': return w; case 'rate': return g >= 3 ? Math.round(w / g * 100) : 0; case 'mvp': return x.mvp || 0; case 'imp': return x.impWins || 0; case 'neu': return x.neuWins || 0; case 'streak': return x.bestStreak || 0; case 'rank': return x.rankPts || 0; default: return w * 25 + (x.mvp || 0) * 12 + g * 2 + (x.bestStreak || 0) * 6; }
      };
      const all = DB.users.filter(x => (x.games || 0) > 0 || tab === 'score').map(x => ({ name: x.name, level: levelFromExp(x.exp || 0), color: x.color, value: val(x), id: x.id })).filter(x => x.value > 0 || tab === 'score').sort((a, b) => b.value - a.value);
      const list = all.slice(0, 50).map(x => ({ name: x.name, level: x.level, color: x.color, value: x.value }));
      let me = null; if (user) { const idx = all.findIndex(x => x.id === user.id); if (idx >= 0) me = { rank: idx + 1, value: all[idx].value }; }
      return sendJson(res, 200, { ok: true, list, me });
    }
    // ---- 好友 / 私信 ----
    if (route.startsWith('/friends') || route === '/messages') {
      if (!user) return sendJson(res, 401, { ok: false, error: '未登录' });
      if (m === 'GET' && route === '/friends') {
        const out = [];
        for (const f of DB.friendships) {
          if (f.a !== user.id && f.b !== user.id) continue; const oid = f.a === user.id ? f.b : f.a; const ou = findUserById(oid); if (!ou) continue;
          out.push({ id: ou.id, name: ou.name, color: ou.color, online: !!onlineUsers.has(ou.id), pending: f.status === 'pending' && f.to === user.id ? true : (f.status === 'pending' && f.from === user.id ? false : false), unread: DB.messages.filter(mm => mm.from === ou.id && mm.to === user.id && !mm.read).length, _pendingFrom: f.status === 'pending' ? f.from : 0, _pendingTo: f.status === 'pending' ? f.to : 0 });
        }
        // 只展示已接受 或 别人发给我的待处理请求
        return sendJson(res, 200, { ok: true, friends: out.filter(x => !x._pendingFrom || x._pendingTo === user.id).map(x => ({ id: x.id, name: x.name, color: x.color, online: x.online, pending: x.pending, unread: x.unread })) });
      }
      if (m === 'POST' && route === '/friends/add') {
        const b = await readBody(req); const t = findUserByName(b.name); if (!t) return sendJson(res, 404, { ok: false, error: '用户不存在' });
        if (t.id === user.id) return sendJson(res, 400, { ok: false, error: '不能添加自己' });
        const ex = DB.friendships.find(f => (f.a === user.id && f.b === t.id) || (f.a === t.id && f.b === user.id));
        if (ex) { if (ex.status === 'pending' && ex.from === t.id) { ex.status = 'ok'; saveDB(); return sendJson(res, 200, { ok: true, msg: '已通过对方的好友申请' }); } return sendJson(res, 200, { ok: true, msg: '已经是好友或已申请' }); }
        DB.friendships.push({ a: user.id, b: t.id, from: user.id, to: t.id, status: 'pending', t: Date.now() }); saveDB();
        pushToUser(t.id, { type: 'info', msg: user.name + ' 申请加你为好友' });
        return sendJson(res, 200, { ok: true, msg: '好友申请已发送' });
      }
      if (m === 'POST' && route === '/friends/accept') { const b = await readBody(req); const f = DB.friendships.find(f => f.status === 'pending' && f.to === user.id && f.from === +b.id); if (!f) return sendJson(res, 404, { ok: false, error: '没有待处理的申请' }); f.status = 'ok'; saveDB(); return sendJson(res, 200, { ok: true }); }
      if (m === 'POST' && route === '/friends/remove') { const b = await readBody(req); DB.friendships = DB.friendships.filter(f => !((f.a === user.id && f.b === +b.id) || (f.b === user.id && f.a === +b.id))); saveDB(); return sendJson(res, 200, { ok: true }); }
      if (route === '/messages' && m === 'GET') {
        const withId = +u.searchParams.get('with'); const list = DB.messages.filter(mm => (mm.from === user.id && mm.to === withId) || (mm.from === withId && mm.to === user.id)).slice(-50);
        list.forEach(mm => { if (mm.to === user.id) mm.read = true; }); saveDB();
        return sendJson(res, 200, { ok: true, messages: list.map(mm => ({ from: mm.from, text: mm.text, t: mm.t })) });
      }
      if (route === '/messages' && m === 'POST') {
        const b = await readBody(req); const r = msgRate.get('u' + user.id) || { n: 0, t: Date.now() }; if (Date.now() - r.t > 60e3) { r.t = Date.now(); r.n = 0; } r.n++; msgRate.set('u' + user.id, r);
        if (r.n > 30) return sendJson(res, 429, { ok: false, error: '发送太快了，休息一下' });
        const text = String(b.text || '').trim().slice(0, 200); const to = +b.to; if (!text || !to) return sendJson(res, 400, { ok: false, error: '内容为空' });
        const f = DB.friendships.find(f => f.status === 'ok' && ((f.a === user.id && f.b === to) || (f.b === user.id && f.a === to)));
        if (!f) return sendJson(res, 403, { ok: false, error: '只能给好友发私信' });
        DB.messages.push({ from: user.id, to, text, t: Date.now(), read: false }); if (DB.messages.length > 5000) DB.messages.splice(0, DB.messages.length - 5000); saveDB();
        pushToUser(to, { type: 'info', msg: '收到来自 ' + user.name + ' 的私信' });
        return sendJson(res, 200, { ok: true });
      }
    }
    // ---- 举报 ----
    if (m === 'POST' && route === '/report') {
      if (!user) return sendJson(res, 401, { ok: false, error: '未登录' });
      const b = await readBody(req); const t = findUserByName(b.target); if (!t) return sendJson(res, 404, { ok: false, error: '被举报玩家不存在' });
      if (t.id === user.id) return sendJson(res, 400, { ok: false, error: '不能举报自己' });
      DB.reports.push({ id: uid(), reporter: user.name, target: t.name, targetId: t.id, type: String(b.type || '其他').slice(0, 10), detail: String(b.detail || '').slice(0, 200), t: Date.now() }); saveDB();
      return sendJson(res, 200, { ok: true, msg: '举报已提交，作者会尽快处理' });
    }
    // ---- 作者后台 ----
    if (route.startsWith('/admin')) {
      if (!user || !user.isAdmin) return sendJson(res, 403, { ok: false, error: '仅作者可用' });
      if (route === '/admin/stats' && m === 'GET') return sendJson(res, 200, { ok: true, users: DB.users.length, games: DB.gamesToday.date === today() ? DB.gamesToday.n : 0, rooms: rooms.size, online: onlineUsers.size, reports: DB.reports.length });
      if (route === '/admin/users' && m === 'GET') { const q = String(u.searchParams.get('q') || '').toLowerCase(); const list = DB.users.filter(x => !q || x.name.toLowerCase().includes(q)).slice(0, 100).map(x => ({ id: x.id, name: x.name, level: levelFromExp(x.exp || 0), coins: x.coins || 0, banned: !!(x.bannedUntil && x.bannedUntil > Date.now()) })); return sendJson(res, 200, { ok: true, users: list }); }
      if (route === '/admin/ban' && m === 'POST') { const b = await readBody(req); const t = findUserById(b.id); if (!t) return sendJson(res, 404, { ok: false, error: '用户不存在' }); if (t.isAdmin) return sendJson(res, 400, { ok: false, error: '不能封禁作者' }); t.bannedUntil = Date.now() + Math.max(1, Math.min(365, +b.days || 7)) * 86400e3; const c = connByUser.get(t.id); if (c) wsSend(c, { type: 'kicked', msg: '你已被封禁' }); saveDB(); return sendJson(res, 200, { ok: true }); }
      if (route === '/admin/unban' && m === 'POST') { const b = await readBody(req); const t = findUserById(b.id); if (!t) return sendJson(res, 404, { ok: false, error: '用户不存在' }); t.bannedUntil = 0; saveDB(); return sendJson(res, 200, { ok: true }); }
      if (route === '/admin/announce' && m === 'POST') { const b = await readBody(req); const title = String(b.title || '').trim().slice(0, 40), body = String(b.body || '').trim().slice(0, 500); if (!title || !body) return sendJson(res, 400, { ok: false, error: '标题和内容不能为空' }); DB.announcements.unshift({ id: uid(), title, body, time: new Date().toLocaleString('zh-CN'), pinned: !!b.pinned, by: user.name }); saveDB(); broadcastToAll({ type: 'info', msg: '📢 新公告：' + title }); return sendJson(res, 200, { ok: true }); }
      if (route === '/admin/announce/delete' && m === 'POST') { const b = await readBody(req); DB.announcements = DB.announcements.filter(a => a.id !== +b.id); saveDB(); return sendJson(res, 200, { ok: true }); }
      if (route === '/admin/reports' && m === 'GET') return sendJson(res, 200, { ok: true, reports: DB.reports.slice(-50).reverse() });
    }
    return sendJson(res, 404, { ok: false, error: '接口不存在' });
  } catch (e) {
    return sendJson(res, 400, { ok: false, error: e.message === 'bad json' ? '请求格式错误' : (e.message || '服务器错误') });
  }
});
function announcementsList() { return DB.announcements.slice(0, 30); }
function pushToUser(userId, obj) { const c = connByUser.get(userId); if (c) wsSend(c, obj); }
function broadcastToAll(obj) { for (const c of connByUser.values()) wsSend(c, obj); }

/* ---------------------------- WebSocket（RFC6455 手写） ---------------------------- */
const conns = new Set(), connByUser = new Map(), onlineUsers = new Set();
function wsAccept(key) { return crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64'); }
function wsSend(c, obj) {
  if (!c || c.closed) return;
  let data; try { data = Buffer.from(JSON.stringify(obj)); } catch (e) { return; }
  const len = data.length; let head;
  if (len < 126) head = Buffer.from([0x81, len]);
  else if (len < 65536) { head = Buffer.alloc(4); head[0] = 0x81; head[1] = 126; head.writeUInt16BE(len, 2); }
  else { head = Buffer.alloc(10); head[0] = 0x81; head[1] = 127; head.writeBigUInt64BE(BigInt(len), 2); }
  try { c.sock.write(Buffer.concat([head, data])); } catch (e) { c.closed = true; }
}
function wsRaw(c, opcode, payload) { try { c.sock.write(Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload])); } catch (e) { } }

server.on('upgrade', (req, sock) => {
  const ip = ipOf(req);
  if (isIpBanned(ip)) return sock.destroy();
  if ((connsIp.get(ip) || 0) >= MAX_CONN_IP) return sock.destroy();
  let pathname = '/'; try { pathname = new URL(req.url, 'http://x').pathname; } catch (e) { }
  const key = req.headers['sec-websocket-key'];
  if (pathname !== '/ws' || !key || String(req.headers.upgrade || '').toLowerCase() !== 'websocket') return sock.destroy();
  sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + wsAccept(key) + '\r\n\r\n');
  sock.setNoDelay(true);
  const c = { sock, ip, user: null, room: null, member: null, closed: false, buf: Buffer.alloc(0), bucket: 60, bucketT: Date.now(), lastPong: Date.now() };
  conns.add(c); connsIp.set(ip, (connsIp.get(ip) || 0) + 1);
  c.authTimer = setTimeout(() => { if (!c.user) closeConn(c, 4001, 'auth timeout'); }, 15000);
  sock.on('data', d => { c.buf = Buffer.concat([c.buf, d]); if (c.buf.length > 16384) return closeConn(c, 1009, 'too big'); parseFrames(c); });
  sock.on('close', () => cleanupConn(c)); sock.on('error', () => cleanupConn(c));
});
function closeConn(c, code, reason) { if (c.closed) return; c.closed = true; try { const p = Buffer.alloc(2 + Buffer.byteLength(reason || '')); p.writeUInt16BE(code || 1000, 0); p.write(reason || '', 2); c.sock.write(Buffer.concat([Buffer.from([0x88, p.length]), p])); } catch (e) { } try { c.sock.end(); } catch (e) { } cleanupConn(c); }
function cleanupConn(c) {
  if (c._cleaned) return; c._cleaned = true; c.closed = true;
  clearTimeout(c.authTimer); conns.delete(c); connsIp.set(c.ip, Math.max(0, (connsIp.get(c.ip) || 1) - 1));
  if (c.user && connByUser.get(c.user.id) === c) { connByUser.delete(c.user.id); onlineUsers.delete(c.user.id); }
  if (c.room) leaveRoom(c, true);
}
function parseFrames(c) {
  while (c.buf.length >= 2) {
    const b0 = c.buf[0], b1 = c.buf[1]; const opcode = b0 & 0x0f, masked = b1 & 0x80; let len = b1 & 0x7f, off = 2;
    if (len === 126) { if (c.buf.length < 4) return; len = c.buf.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (c.buf.length < 10) return; len = Number(c.buf.readBigUInt64BE(2)); off = 10; }
    let mask = null; if (masked) { if (c.buf.length < off + 4) return; mask = c.buf.slice(off, off + 4); off += 4; }
    if (c.buf.length < off + len) return;
    let payload = c.buf.slice(off, off + len); if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    c.buf = c.buf.slice(off + len);
    if (opcode === 0x8) return closeConn(c, 1000, 'bye');
    if (opcode === 0x9) { wsRaw(c, 0xA, payload); continue; }
    if (opcode === 0x1) {
      // 每连接消息限频：令牌桶 40 条/秒，突发 60
      const now = Date.now(); c.bucket = Math.min(60, c.bucket + (now - c.bucketT) / 1000 * 40); c.bucketT = now;
      if (c.bucket < 1) return closeConn(c, 1008, 'flood'); c.bucket -= 1;
      let msg; try { msg = JSON.parse(payload.toString('utf8')); } catch (e) { continue; }
      try { onWsMessage(c, msg); } catch (e) { console.error('[ws] 处理异常', e.message); wsSend(c, { type: 'error', msg: '操作异常' }); }
    }
  }
}
function onWsMessage(c, msg) {
  if (!msg || typeof msg.type !== 'string') return;
  if (!c.user) {
    if (msg.type !== 'auth') return wsSend(c, { type: 'auth.error', msg: '请先登录' });
    const u = userByToken(String(msg.token || '')); if (!u) return wsSend(c, { type: 'auth.error', msg: '登录已过期' });
    if (u.bannedUntil && u.bannedUntil > Date.now()) return wsSend(c, { type: 'auth.error', msg: '账号封禁中' });
    const old = connByUser.get(u.id); if (old && old !== c) { wsSend(old, { type: 'kicked', msg: '账号在其他设备登录' }); closeConn(old, 4002, 'replaced'); }
    c.user = u; connByUser.set(u.id, c); onlineUsers.add(u.id); clearTimeout(c.authTimer);
    return wsSend(c, { type: 'auth.ok', user: pubUser(u) });
  }
  const t = msg.type;
  if (t === 'ping') return wsSend(c, { type: 'pong' });
  if (t === 'lobby.list') return wsSend(c, { type: 'rooms', rooms: roomList() });
  if (t === 'room.create') return createRoom(c, msg);
  if (t === 'room.join') return joinRoom(c, String(msg.code || '').toUpperCase(), String(msg.password || ''));
  if (t === 'room.leave') return leaveRoom(c);
  if (t === 'room.map') { const r = c.room; if (!r || r.hostId !== c.user.id || r.state !== 'waiting') return; r.mapIdx = (r.mapIdx + 1) % MAPS.length; r.map = MAPS[r.mapIdx]; sendRoomState(r); return; }
  if (t === 'room.start') return startGame(c);
  const r = c.room, m = c.member; if (!r || !m) return;
  if (t === 'input') return onInput(c, msg);
  if (t === 'task') return onTask(c, msg);
  if (t === 'kill') return onKill(c);
  if (t === 'report') return onReport(c);
  if (t === 'button') return onButton(c);
  if (t === 'sabotage') return onSabotage(c, msg);
  if (t === 'fix') return onFix(c);
  if (t === 'chat') return onChat(c, msg);
  if (t === 'vote') return onVote(c, msg);
  if (t === 'skill') return onSkill(c);
}

/* ---------------------------- 房间 ---------------------------- */
const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newCode() { for (; ;) { let s = ''; for (let i = 0; i < 5; i++) s += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]; if (!rooms.has(s)) return s; } }
function roomList() { return [...rooms.values()].map(r => ({ code: r.code, host: (findUserById(r.hostId) || {}).name || '房主', mapName: MAPS[r.mapIdx].name, count: r.members.filter(m => !m.spectator).length, max: r.max, state: r.state, locked: !!r.password })); }
function roomJson(r) { return { code: r.code, hostId: r.hostId, mapIdx: r.mapIdx, mapName: MAPS[r.mapIdx].name, max: r.max, state: r.state, locked: !!r.password, settings: r.settings, players: r.members.filter(m => !m.spectator).map(m => ({ id: m.id, name: m.name, color: m.color, ci: m.ci })) }; }
function sendRoomState(r) { for (const mm of r.members) if (mm.ws) wsSend(mm.ws, { type: 'room.state', room: roomJson(r) }); }
function lobbyBroadcast() { const roomsList = roomList(); for (const c of connByUser.values()) if (!c.room) wsSend(c, { type: 'rooms', rooms: roomsList }); }
function mkMember(c) { const u = c.user; let ci = COLORS.findIndex(x => x.c === u.color); if (ci < 0) ci = (u.id * 7) % COLORS.length; return { id: u.id, name: u.name, color: COLORS[ci].c, ci, ws: c, spectator: false, alive: true, role: 'crew', team: 'crew', x: 0, y: 0, cd: 0, cdSab: 0, myTasks: [], tasksDone: [], taskCount: 0, kills: 0, votesRight: 0, emergencyLeft: 1, shield: 0, fixes: 0, lastInputT: 0, usesLeft: 1, stun: 0, phantom: 0, shape: 0, trackedUntil: 0, eaten: 0, bountyScore: 0, bountyTarget: -1, execTarget: -1, loverId: -1 }; }
function createRoom(c, msg) {
  if (c.room) leaveRoom(c);
  const mapIdx = Math.max(0, Math.min(MAPS.length - 1, msg.mapIdx | 0));
  const s = msg.settings || {};
  const r = { code: newCode(), hostId: c.user.id, mapIdx, map: MAPS[mapIdx], max: 20, password: (/^\d{4}$/.test(String(msg.password || '')) ? String(msg.password) : ''), state: 'waiting', phase: 'play', settings: { discuss: Math.max(FAST ? 2 : 15, Math.min(120, s.discuss | 0 || (FAST ? 2 : CFG.MEET_DISCUSS))), vote: Math.max(FAST ? 2 : 15, Math.min(120, s.vote | 0 || (FAST ? 2 : CFG.MEET_VOTE))), special: s.special !== false, neutral: s.neutral !== false, spectate: s.spectate !== false }, members: [], t: 0, timer: null, acc: 0, corpses: [], sabotage: null, traps: [], bombs: [], barriers: [], tasksDone: 0, tasksTotal: 1, meeting: null, over: null };
  rooms.set(r.code, r);
  const mm = mkMember(c); r.members.push(mm); c.room = r; c.member = mm;
  sendRoomState(r); lobbyBroadcast();
}
function joinRoom(c, code, pw) {
  const r = rooms.get(code); if (!r) return wsSend(c, { type: 'error', msg: '房间不存在或已解散' });
  if (c.room && c.room !== r) leaveRoom(c);
  // 断线重连：同 id 已在房间
  const exist = r.members.find(m => m.id === c.user.id);
  if (exist) { exist.ws = c; c.room = r; c.member = exist; sendRoomState(r); if (r.state === 'playing') broadcastState(r); return; }
  if (r.members.length >= r.max) return wsSend(c, { type: 'error', msg: '房间已满（20 人）' });
  if (r.password && String(pw || '') !== r.password) return wsSend(c, { type: 'error', msg: '房间密码错误（4 位数字）', needPw: true });
  if (r.state === 'playing' && !r.settings.spectate) return wsSend(c, { type: 'error', msg: '游戏已开始，且房主关闭了观战' });
  const mm = mkMember(c); mm.spectator = r.state === 'playing'; if (mm.spectator) { mm.alive = false; mm.team = 'crew'; mm.role = 'spectator'; }
  r.members.push(mm); c.room = r; c.member = mm;
  sendRoomState(r); lobbyBroadcast(); if (r.state === 'playing') broadcastState(r);
}
function leaveRoom(c, silent) {
  const r = c.room; if (!r) return; c.room = null; c.member = null;
  const i = r.members.findIndex(m => m.ws === c && m.id === (c.user && c.user.id)); if (i >= 0) r.members.splice(i, 1);
  if (!r.members.length) { if (r.timer) clearInterval(r.timer); rooms.delete(r.code); lobbyBroadcast(); return; }
  if (r.hostId === c.user.id) { r.hostId = r.members[0].id; sendRoomState(r); }
  if (r.phase === 'play' && r.state === 'playing') checkWin(r); else if (r.state === 'waiting' && !silent) sendRoomState(r);
  lobbyBroadcast();
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1);[a[i], a[j]] = [a[j], a[i]]; } return a; }
const ri = (a, b) => a + crypto.randomInt(b - a + 1);

function startGame(c) {
  const r = c.room; if (!r) return; if (r.hostId !== c.user.id) return wsSend(c, { type: 'error', msg: '只有房主可以开始游戏' });
  if (r.state === 'playing') return;
  const ps = r.members.filter(m => !m.spectator); const n = ps.length;
  if (n < 4) return wsSend(c, { type: 'error', msg: '至少需要 4 名玩家' });
  const map = r.map = MAPS[r.mapIdx];
  // 分配职业（v2：25 种职业全开放）
  const order = shuffle(ps.slice()); const impN = n <= 6 ? 1 : n <= 11 ? 2 : 3;
  const neuCount = (r.settings.neutral && r.settings.special) ? (n >= 15 ? 2 : n >= 10 ? 1 : 0) : 0;
  const imps = order.slice(0, impN), neu = order.slice(impN, impN + neuCount), rest = order.slice(impN + neuCount);
  for (const m of ps) { m.alive = true; m.ejected = false; m.deadT = 0; }
  const impPool = ['shapeshifter', 'janitor', 'phantom', 'bomber', 'trapper', 'saboteur'];
  imps.forEach((m, i) => { m.role = (i === 0 || !r.settings.special) ? 'impostor' : impPool[crypto.randomInt(impPool.length)]; m.team = 'imp'; });
  if (neuCount >= 2) neu.forEach(m => { m.role = 'lovers'; m.team = 'neutral'; });
  else if (neuCount === 1) { neu[0].role = ['jester', 'executioner', 'vulture', 'bounty', 'survivor'][crypto.randomInt(5)]; neu[0].team = 'neutral'; }
  const spPool = r.settings.special ? ['sheriff', 'medic', 'engineer', 'detective', 'guard', 'tracker', 'medium', 'mechanic', 'scanner', 'hacker', 'mayor'] : [];
  const nSp = Math.min(spPool.length, Math.max(0, Math.min(rest.length - 2, n >= 10 ? 4 : n >= 6 ? 3 : 2)));
  const sp = shuffle(spPool.slice()).slice(0, nSp);
  rest.forEach((m, i) => { m.role = i < sp.length ? sp[i] : 'crew'; m.team = 'crew'; });
  // 分配任务
  r.tasksTotal = 0; r.tasksDone = 0; r.corpses = []; r.sabotage = null; r.meeting = null; r.over = null; r.t = 0;
  ps.forEach((m, i) => {
    const s = map.spawn[i % map.spawn.length]; m.x = s[0]; m.y = s[1]; m.dir = 0; m.cd = m.team === 'imp' ? (FAST ? 1 : 15) : 0; m.cdSab = FAST ? 1 : 10; m.kills = 0; m.taskCount = 0; m.tasksDone = []; m.votesRight = 0; m.emergencyLeft = 1; m.shield = 0; m.myTasks = []; m.lastInputT = 0; m.spectator = false;
    m.usesLeft = ROLE_BY_ID[m.role] ? ROLE_BY_ID[m.role].uses : 1; m.stun = 0; m.phantom = 0; m.shape = 0; m.trackedUntil = 0; m.eaten = 0; m.bountyScore = 0; m.execTarget = -1; m.bountyTarget = -1; m.loverId = -1;
    if (m.role === 'bounty') { const cs = ps.filter(x => x.team === 'crew'); m.bountyTarget = cs.length ? cs[crypto.randomInt(cs.length)].id : -1; }
    if (m.role === 'executioner') { const cs = ps.filter(x => x.team === 'crew'); m.execTarget = cs.length ? cs[crypto.randomInt(cs.length)].id : -1; }
    if (m.role === 'survivor' || m.role === 'lovers') m.usesLeft = 99;
    if (m.team === 'crew') { const all = map.tasks.map(t => t.i); m.myTasks = shuffle(all.slice()).slice(0, ri(4, 8)); r.tasksTotal += m.myTasks.length; }
  });
  if (r.tasksTotal <= 0) r.tasksTotal = 1;
  { const lv = ps.filter(m => m.role === 'lovers'); lv.forEach(m => { const o = lv.find(x => x !== m); m.loverId = o ? o.id : -1; }); }
  r.traps = []; r.bombs = []; r.barriers = [];
  for (const m of r.members) if (m.spectator) { m.alive = false; }
  r.state = 'playing'; r.phase = 'play';
  if (r.timer) clearInterval(r.timer);
  r.timer = setInterval(() => gameTick(r), 100);
  for (const m of r.members) sendRoomState(r), wsSend(m.ws, { type: 'room.state', room: roomJson(r) });
  broadcastState(r); lobbyBroadcast();
  console.log('[room ' + r.code + '] 开局：' + n + ' 人，地图 ' + map.name + '，潜伏者 ' + impN + '，中立 ' + neuCount);
}

/* ---------------------------- 对局（服务器权威） ---------------------------- */
function walkable(M, x, y) { if (x < 0 || y < 0 || x >= M.W || y >= M.H) return false; return M.grid[(y | 0) * M.W + (x | 0)] === 1; }
function canStand(M, x, y) { const rd = CFG.RADIUS; return walkable(M, x, y) && walkable(M, x + rd, y) && walkable(M, x - rd, y) && walkable(M, x, y + rd) && walkable(M, x, y - rd); }
const SAB_TIME = { lights: 0, comms: 0, o2: CFG.O2_TIME, reactor: CFG.REACTOR_TIME, fire: CFG.FIRE_TIME, meteor: CFG.METEOR_TIME, lock: CFG.LOCK_TIME };

function gameTick(r) {
  if (r.state !== 'playing') return;
  const dt = 0.1;
  if (r.phase === 'meeting' && r.meeting) {
    const mt = r.meeting;
    if (mt.stage === 'discuss') { mt.discussT -= dt; if (mt.discussT <= 0) { mt.stage = 'vote'; mt.voteT = r.settings.vote; } }
    else { mt.voteT -= dt; if (mt.voteT <= 0) finishVote(r); }
  } else if (r.phase === 'play') {
    r.t += dt;
    for (const m of r.members) { if (m.cd > 0) m.cd = Math.max(0, m.cd - dt); if (m.cdSab > 0) m.cdSab = Math.max(0, m.cdSab - dt); if (m.shield > 0) m.shield = Math.max(0, m.shield - dt); if (m.stun > 0) m.stun = Math.max(0, m.stun - dt); if (m.phantom > 0) m.phantom = Math.max(0, m.phantom - dt); if (m.shape > 0) m.shape = Math.max(0, m.shape - dt); }
    for (let i = (r.traps || []).length - 1; i >= 0; i--) { const tr = r.traps[i]; if (r.t >= tr.until) { r.traps.splice(i, 1); continue; } const q = r.members.find(x => x.alive && !x.spectator && x.team !== 'imp' && Math.hypot(x.x - tr.x, x.y - tr.y) < 0.6); if (q) { q.stun = 2; r.traps.splice(i, 1); } }
    for (let i = (r.bombs || []).length - 1; i >= 0; i--) { const b = r.bombs[i]; if (r.t >= b.until) { r.bombs.splice(i, 1); for (const q of r.members) if (q.alive && !q.spectator && q.team === 'crew' && Math.hypot(q.x - b.x, q.y - b.y) <= 1.6) { if (q.shield > 0) q.shield = 0; else killMember(r, q); } checkWin(r); } }
    for (let i = (r.barriers || []).length - 1; i >= 0; i--) if (r.t >= r.barriers[i].until) r.barriers.splice(i, 1);
    if (r.sabotage && r.sabotage.until && r.t >= r.sabotage.until) { const type = r.sabotage.type; if (type === 'meteor' || type === 'lock') { r.sabotage = null; } else { endGame(r, r.members.filter(m => m.team === 'imp' && !m.spectator).map(m => m.id), 'imp', '破坏成功：' + SAB_NAME[type]); return; } }
  }
  r.acc += dt; if (r.acc >= 0.15) { r.acc = 0; broadcastState(r); }
}
const SAB_NAME = { lights: '断电', comms: '通信干扰', o2: '氧气泄漏', reactor: '反应堆熔毁', fire: '火灾', meteor: '陨石雨', lock: '锁门' };
function sabFixPoints(r) {
  const s = r.sabotage, sp = r.map.special; if (!s) return [];
  if (s.type === 'lights') return [sp.elec]; if (s.type === 'comms') return [sp.comms]; if (s.type === 'o2') return sp.o2; if (s.type === 'reactor') return sp.reactor; if (s.type === 'fire') return [s.pt]; if (s.type === 'meteor') return [sp.elec];
  return [];
}
function nearSabFix(r, m) { if (r.sabotage && r.sabotage.type === 'lock') return true; return sabFixPoints(r).some(q => q && Math.hypot(q[0] - m.x, q[1] - m.y) < 1.9); }

function broadcastState(r) {
  if (r.state !== 'playing') return;
  for (const m of r.members) { if (m.ws) wsSend(m.ws, buildState(r, m)); }
}
function buildState(r, m) {
  const reveal = r.phase === 'over';
  const st = {
    type: 'state', t: +r.t.toFixed(2), phase: r.phase, mapIdx: r.mapIdx, settings: r.settings,
    players: r.members.map(p => ({ id: p.id, name: p.name, ci: p.ci, x: +p.x.toFixed(2), y: +p.y.toFixed(2), alive: !!p.alive, spectator: !!p.spectator, stun: p.stun > 0, shield: p.shield > 0, role: reveal ? p.role : undefined, team: reveal ? p.team : undefined })),
    corpses: r.corpses.map(c => ({ x: +c.x.toFixed(2), y: +c.y.toFixed(2), ci: c.ci })),
    sabotage: r.sabotage ? { type: r.sabotage.type, until: +r.sabotage.until.toFixed(2), pt: r.sabotage.pt || null } : null,
    tasksDone: r.tasksDone, tasksTotal: r.tasksTotal,
    meeting: r.meeting ? { stage: r.meeting.stage, discussT: Math.max(0, +r.meeting.discussT.toFixed(1)), voteT: Math.max(0, +r.meeting.voteT.toFixed(1)), chat: r.meeting.chat, votes: r.meeting.votes, reason: r.meeting.reason } : null,
    over: r.phase === 'over' && r.over ? { team: r.over.team, reason: r.over.reason, winners: r.over.winners, you: m._you || null } : null,
  };
  if (m.spectator) st.me = { id: m.id, role: 'spectator', team: 'crew', spectator: true, cd: 0, cdSab: 0, myTasks: [], tasksDone: [], kills: 0, tasks: 0 };
  else st.me = { id: m.id, role: m.role, team: m.team, cd: +Math.max(0, m.cd).toFixed(1), cdSab: +Math.max(0, m.cdSab).toFixed(1), myTasks: m.myTasks, tasksDone: m.tasksDone, kills: m.kills, tasks: m.taskCount, alive: !!m.alive };
  return st;
}

function inBarrier(r, x, y) { for (const b of (r.barriers || [])) if (Math.hypot(x - b.x, y - b.y) < 0.62) return true; return false; }
function onInput(c, msg) {
  const r = c.room, m = c.member; if (!r || r.state !== 'playing' || r.phase !== 'play') return;
  if (m.stun > 0) return;
  if (m.spectator || !m.alive) { if (!m.spectator) { /* 幽灵可自由移动，用于观战 */ } }
  const x = +msg.x, y = +msg.y; if (!isFinite(x) || !isFinite(y) || Math.abs(x) > 500 || Math.abs(y) > 500) return;
  const now = Date.now(); const dt = Math.min(1, (now - (m.lastInputT || now)) / 1000); m.lastInputT = now;
  const dx = x - m.x, dy = y - m.y, d = Math.hypot(dx, dy);
  const maxd = CFG.SPEED_IMP * Math.max(dt, 0.05) * 1.7 + 0.6; // 反加速外挂：位移不得超过速度上限
  if (d > maxd) { const k = maxd / d; const nx = m.x + dx * k, ny = m.y + dy * k; if (canStand(r.map, nx, ny) && !inBarrier(r, nx, ny)) { m.x = nx; m.y = ny; } return; }
  if (canStand(r.map, x, y) && !inBarrier(r, x, y)) { m.x = x; m.y = y; }
  else if (canStand(r.map, x, m.y) && !inBarrier(r, x, m.y)) m.x = x; else if (canStand(r.map, m.x, y) && !inBarrier(r, m.x, y)) m.y = y;
}
function onTask(c, msg) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'play' || r.state !== 'playing' || !m || m.spectator || !m.alive) return;
  const ti = msg.ti | 0; if (m.team !== 'crew' || m.myTasks.indexOf(ti) < 0 || m.tasksDone.indexOf(ti) >= 0) return;
  const t = r.map.tasks[ti]; if (!t || Math.hypot(t.x - m.x, t.y - m.y) > 2.0) return; // 必须在任务点旁
  m.tasksDone.push(ti); m.taskCount++; r.tasksDone++;
  if (r.tasksDone >= r.tasksTotal) { endGame(r, r.members.filter(x => x.team === 'crew' && !x.spectator).map(x => x.id), 'crew', '全体任务完成！'); return; }
  broadcastState(r);
}
function killMember(r, v, name) { v.alive = false; v.deadT = r.t; if (r.corpses.length < 12) r.corpses.push({ x: v.x, y: v.y, ci: v.ci, name: v.name }); }
function onKill(c) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'play' || r.state !== 'playing' || !m || m.spectator || !m.alive) return;
  const canKill = m.team === 'imp' || m.role === 'sheriff'; if (!canKill || m.cd > 0) return;
  let best = null, bd = 1.8;
  for (const q of r.members) { if (q === m || q.spectator || !q.alive) continue; if (m.team === 'imp' && q.team === 'imp') continue; const d = Math.hypot(q.x - m.x, q.y - m.y); if (d < bd) { bd = d; best = q; } }
  if (!best) return;
  m.cd = FAST ? 1 : CFG.KILL_CD;
  if (m.role === 'sheriff') {
    if (best.team === 'imp') { killMember(r, best); m.kills++; r.meeting = null; } else { m.alive = false; m.ejected = true; }
    broadcastState(r); checkWin(r); return;
  }
  if (best.shield > 0) { best.shield = 0; broadcastState(r); return; }
  m.kills++; killMember(r, best); broadcastState(r);
  if (m.role === 'bounty' && best.id === m.bountyTarget) {
    m.bountyScore = (m.bountyScore || 0) + 1;
    const cs = r.members.filter(x => x.team === 'crew' && x.alive && !x.spectator);
    m.bountyTarget = cs.length ? cs[crypto.randomInt(cs.length)].id : -1;
    if (m.bountyScore >= 3) { endGame(r, [m.id], 'neutral', '赏金猎人集满 3 分'); return; }
  }
  checkWin(r);
}
function startMeeting(r, caller, reason, text) {
  if (r.phase !== 'play') return;
  r.phase = 'meeting'; r.sabotage = null; r.corpses = [];
  r.meeting = { stage: 'discuss', discussT: r.settings.discuss, voteT: r.settings.vote, votes: {}, chat: [{ sys: true, text }], reason, caller: caller ? caller.id : -1 };
  broadcastState(r);
}
function onReport(c) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'play' || !m || m.spectator || !m.alive) return;
  const i = r.corpses.findIndex(k => Math.hypot(k.x - m.x, k.y - m.y) < 1.8); if (i < 0) return;
  const cp = r.corpses[i];
  startMeeting(r, m, 'body', '🚨 ' + m.name + ' 报告了一具尸体（' + cp.name + '）！');
}
function onButton(c) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'play' || !m || m.spectator || !m.alive) return;
  const e = r.map.special.emergency; if (Math.hypot(e[0] - m.x, e[1] - m.y) > 2.2 || m.emergencyLeft <= 0) return;
  m.emergencyLeft--; startMeeting(r, m, 'button', '🔔 ' + m.name + ' 按下了紧急按钮！');
}
function onSabotage(c, msg) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'play' || r.state !== 'playing' || !m || m.team !== 'imp' || !m.alive) return;
  const type = String(msg.s || ''); if (!(type in SAB_TIME) || r.sabotage || m.cdSab > 0) return;
  const s = { type, until: SAB_TIME[type] > 0 ? r.t + SAB_TIME[type] : 0, by: m.id, pt: null };
  if (type === 'fire') { const rm = r.map.rooms[crypto.randomInt(r.map.rooms.length)]; s.pt = [rm.x + rm.w / 2, rm.y + rm.h / 2]; }
  r.sabotage = s; m.cdSab = m.role === 'saboteur' ? 10 : 20; broadcastState(r);
}
function onFix(c) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'play' || !m || m.spectator || !m.alive || !r.sabotage) return;
  if (!nearSabFix(r, m)) return;
  r.sabotage = null; m.fixes++; broadcastState(r);
}
function onChat(c, msg) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'meeting' || !r.meeting || r.meeting.stage !== 'discuss' || !m || m.spectator || !m.alive) return;
  const text = String(msg.text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80); if (!text) return;
  r.meeting.chat.push({ from: m.name, color: m.color, text }); if (r.meeting.chat.length > 200) r.meeting.chat.shift();
  broadcastState(r);
}
function onVote(c, msg) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'meeting' || !r.meeting || r.meeting.stage !== 'vote' || !m || m.spectator || !m.alive) return;
  if (r.meeting.votes[m.id] != null) return; // 每人一票，不可改
  if (msg.target === 'skip' || msg.target == null) r.meeting.votes[m.id] = 'skip';
  else { const t = r.members.find(x => x.id === +msg.target); if (!t || !t.alive || t.spectator || t.id === m.id) return; r.meeting.votes[m.id] = t.id; }
  const aliveN = r.members.filter(x => x.alive && !x.spectator).length;
  broadcastState(r);
  if (Object.keys(r.meeting.votes).length >= aliveN) setTimeout(() => { if (r.meeting && r.phase === 'meeting') finishVote(r); }, 800);
}
function finishVote(r) {
  const mt = r.meeting; if (!mt) return;
  const tally = {}; let max = 0, cands = [];
  for (const k in mt.votes) { const t = mt.votes[k]; if (t === 'skip' || t == null) continue; const voter = r.members.find(x => x.id === +k); const w = (voter && voter.role === 'mayor' && voter.alive) ? 2 : 1; tally[t] = (tally[t] || 0) + w; if (tally[t] > max) { max = tally[t]; cands = [+t]; } else if (tally[t] === max) cands.push(+t); }
  let ejected = cands.length === 1 ? r.members.find(x => x.id === cands[0]) : null;
  r.meeting = null; r.phase = 'play';
  if (ejected) {
    ejected.alive = false; ejected.ejected = true; ejected.deadT = r.t;
    // 正确投票奖励
    if (ejected.team === 'imp') for (const k in mt.votes) if (+mt.votes[k] === ejected.id) { const v = r.members.find(x => x.id === +k); if (v) v.votesRight++; }
  }
  for (const m of r.members) { if (m.cd > 0) m.cd = Math.max(0, m.cd * 0.5); const s = r.map.spawn[(r.members.indexOf(m)) % r.map.spawn.length]; if (m.alive && !m.spectator) { m.x = s[0]; m.y = s[1]; } }
  const ej = ejected ? { id: ejected.id, name: ejected.name, role: ejected.role, team: ejected.team } : null;
  for (const m of r.members) if (m.ws) wsSend(m.ws, { type: 'meeting.end', ejected: ej });
  if (ejected && ejected.role === 'jester') { endGame(r, [ejected.id], 'neutral', '小丑被放逐，单独获胜'); return; }
  if (ejected) { const ex = r.members.find(x => x.role === 'executioner' && x.execTarget === ejected.id && x.alive); if (ex) { endGame(r, [ex.id], 'neutral', '刽子手的目标被放逐'); return; } }
  broadcastState(r);
  checkWin(r);
}
function checkWin(r) {
  if (r.state !== 'playing' || r.phase === 'over') return;
  const alive = r.members.filter(m => m.alive && !m.spectator);
  const imps = alive.filter(m => m.team === 'imp'), crew = alive.filter(m => m.team === 'crew');
  if (r.tasksDone >= r.tasksTotal && r.tasksTotal > 0) return endGame(r, r.members.filter(m => m.team === 'crew' && !m.spectator).map(m => m.id), 'crew', '全体任务完成！');
  if (imps.length === 0) return endGame(r, r.members.filter(m => m.team === 'crew' && !m.spectator).map(m => m.id), 'crew', '所有潜伏者已出局！');
  for (const m of alive) {
    if (m.role === 'survivor' && alive.length <= 3) return endGame(r, [m.id], 'neutral', '幸存者撑到了最后三人');
    if (m.role === 'vulture' && m.eaten >= 3) return endGame(r, [m.id], 'neutral', '拾荒者吃掉了 3 具尸体');
    if (m.role === 'bounty' && m.bountyScore >= 3) return endGame(r, [m.id], 'neutral', '赏金猎人集满 3 分');
  }
  if (imps.length >= crew.length) return endGame(r, r.members.filter(m => m.team === 'imp').map(m => m.id), 'imp', '潜伏者人数达到平衡');
  const lv = alive.filter(m => m.role === 'lovers');
  if (lv.length === 2 && alive.length <= 2) return endGame(r, lv.map(m => m.id), 'neutral', '恋偶两人一同活到最后');
}
function onSkill(c) {
  const r = c.room, m = c.member; if (!r || r.phase !== 'play' || r.state !== 'playing' || !m || m.spectator || !m.alive) return;
  const info = msg => wsSend(c, { type: 'info', msg });
  const R = ROLE_BY_ID[m.role] || {}; if (m.cd > 0) return info('技能冷却中（' + Math.ceil(m.cd) + 's）');
  if (R.uses && R.uses < 99 && m.usesLeft <= 0) return info('技能次数已用完');
  const spend = cd => { m.cd = cd || 0; if (R.uses && R.uses < 99) m.usesLeft--; };
  const near = maxD => { let best = null, bd = maxD; for (const q of r.members) { if (q === m || q.spectator || !q.alive) continue; const d = Math.hypot(q.x - m.x, q.y - m.y); if (d < bd) { bd = d; best = q; } } return best; };
  switch (m.role) {
    case 'medic': { const t = near(6); if (!t || t.shield > 0) return info('附近没有需要保护的玩家'); t.shield = CFG.SHIELD_TIME; spend(20); broadcastState(r); return info('已为 ' + t.name + ' 加上护盾'); }
    case 'detective': { const t = near(4); if (!t) return info('附近没有可查验的玩家'); spend(25); return info('🔍 查验结果：' + t.name + (t.team === 'imp' ? ' 是潜伏者！' : ' 不是潜伏者')); }
    case 'scanner': { spend(R.cd); const alive = r.members.filter(q => q.alive && !q.spectator); return info('📷 扫描结果：' + alive.map(q => q.name + '[' + (q.team === 'imp' ? '潜伏者' : q.team === 'crew' ? '船员' : '中立') + ']').join('、')); }
    case 'hacker': { const ti = (m.myTasks || []).find(i => m.tasksDone.indexOf(i) < 0); if (ti == null) return info('没有可黑入完成的任务了'); spend(0); m.tasksDone.push(ti); m.taskCount++; r.tasksDone++; broadcastState(r); if (r.tasksDone >= r.tasksTotal) endGame(r, r.members.filter(x => x.team === 'crew' && !x.spectator).map(x => x.id), 'crew', '全体任务完成！'); return info('💻 系统已黑入，任务自动完成！'); }
    case 'engineer': { const v = (r.map.vents || []).find(v => Math.hypot(v.x - m.x, v.y - m.y) < 1.2); if (!v) return info('要站在通风口旁边才能钻'); const grp = r.map.vents.filter(x => x.group === v.group && x !== v); if (!grp.length) return info('没有其他通风口'); const to = grp[crypto.randomInt(grp.length)]; m.x = to.x; m.y = to.y; spend(8); broadcastState(r); return; }
    case 'guard': { r.barriers.push({ x: m.x, y: m.y, until: r.t + CFG.BARRICADE_TIME }); spend(25); broadcastState(r); return info('屏障已放置（10 秒）'); }
    case 'tracker': { const t = near(5); if (!t) return info('附近没有可追踪的玩家'); t.trackedUntil = r.t + CFG.TRACK_TIME; spend(20); return info('已追踪 ' + t.name + '（20 秒）'); }
    case 'medium': { spend(30); const ds = r.members.filter(q => !q.alive && !q.spectator); if (!ds.length) return info('还没有人遇害'); const v = ds[ds.length - 1]; return info('🔮 最近一名死者是 ' + v.name + '，身份：' + (ROLE_BY_ID[v.role] ? ROLE_BY_ID[v.role].n : v.role)); }
    case 'mechanic': { if (!r.sabotage) return info('当前没有破坏需要修复'); if (r.sabotage.type === 'o2' || r.sabotage.type === 'reactor') return info('倒计时类破坏无法远程修复，快去现场！'); r.sabotage = null; spend(25); broadcastState(r); return info('远程修复成功'); }
    case 'shapeshifter': { const t = near(6); if (!t) return info('附近没有人可以变形'); m.shape = CFG.SHAPE_TIME; spend(25); return info('已变成 ' + t.name + ' 的外观（15 秒）'); }
    case 'janitor': { const i = r.corpses.findIndex(k => Math.hypot(k.x - m.x, k.y - m.y) < 1.6); if (i < 0) return info('附近没有尸体'); r.corpses.splice(i, 1); spend(20); broadcastState(r); return info('尸体已清理'); }
    case 'phantom': { m.phantom = CFG.PHANTOM_TIME; spend(25); return info('隐身中（8 秒）'); }
    case 'bomber': { r.bombs.push({ x: m.x, y: m.y, until: r.t + CFG.BOMB_TIME }); spend(25); return info('炸弹已放置，10 秒后爆炸（只伤船员）！'); }
    case 'trapper': { r.traps.push({ x: m.x, y: m.y, until: r.t + CFG.TRAP_TIME }); spend(20); return info('陷阱已放置（12 秒内踩中者定身 2 秒）'); }
    case 'vulture': { const i = r.corpses.findIndex(k => Math.hypot(k.x - m.x, k.y - m.y) < 1.6); if (i < 0) return info('附近没有尸体'); r.corpses.splice(i, 1); m.eaten++; spend(10); broadcastState(r); if (m.eaten >= 3) endGame(r, [m.id], 'neutral', '拾荒者吃掉了 3 具尸体'); return info('吃掉了一具尸体（' + m.eaten + '/3）'); }
    case 'crew': case 'mayor': case 'survivor': case 'saboteur': case 'jester': case 'lovers': case 'executioner': case 'bounty': case 'sheriff': case 'impostor': return info('该职业没有主动技能（击杀/破坏请用对应按钮）');
  }
  return info('该职业的主动技能暂未开放');
}

/* ---------------------------- 结算 ---------------------------- */
function endGame(r, winners, team, reason) {
  if (r.state !== 'playing' || r.phase === 'over') return;
  r.phase = 'over'; r.meeting = null; r.sabotage = null;
  if (r.timer) { clearInterval(r.timer); r.timer = null; }
  // MVP：获胜方 score = kills*2 + tasks + votesRight*2
  let mvpId = null, best = -1;
  for (const m of r.members) { if (m.spectator || !winners.includes(m.id)) continue; const sc = m.kills * 2 + m.taskCount + m.votesRight * 2; if (sc > best) { best = sc; mvpId = best > 0 ? m.id : null; } }
  for (const m of r.members) {
    if (m.spectator || !m.ws) continue;
    const win = winners.includes(m.id); const isMvp = m.id === mvpId;
    const u = findUserById(m.id); if (!u) continue;
    const beforeLv = levelFromExp(u.exp || 0);
    const exp = 10 + (win ? 30 : 0) + (isMvp ? 15 : 0);
    const coins = 20 + (win ? 40 : 0) + (isMvp ? 20 : 0) + Math.min(20, m.votesRight * 5);
    u.exp = (u.exp || 0) + exp; u.coins = (u.coins || 0) + coins; const afterLv = levelFromExp(u.exp);
    if (afterLv > beforeLv) u.coins += 50 * afterLv;
    u.games = (u.games || 0) + 1; u.mvp = (u.mvp || 0) + (isMvp ? 1 : 0);
    if (win) { u.wins = (u.wins || 0) + 1; u.streak = (u.streak || 0) + 1; u.bestStreak = Math.max(u.bestStreak || 0, u.streak); if (team === 'imp') u.impWins = (u.impWins || 0) + 1; if (team === 'neutral') u.neuWins = (u.neuWins || 0) + 1; } else u.streak = 0;
    const rpDelta = (win ? 18 : -8) + (isMvp ? 4 : 0); u.rankPts = Math.max(0, (u.rankPts || 0) + rpDelta);
    m._you = { coins, exp, mvp: isMvp, levelUp: afterLv > beforeLv, level: afterLv, rankPts: u.rankPts, rankDelta: rpDelta };
  }
  if (DB.gamesToday.date !== today()) DB.gamesToday = { date: today(), n: 0 };
  DB.gamesToday.n++;
  r.over = { team, reason, winners };
  // 先广播结算状态，再把房间切回等待态（便于再来一局）
  broadcastState(r);
  r.state = 'waiting';
  for (const m of r.members) { m._you = null; }
  sendRoomState(r); lobbyBroadcast(); saveDB();
  console.log('[room ' + r.code + '] 结束：' + team + ' 胜利（' + reason + '）');
}

/* ---------------------------- 心跳 & 启动 ---------------------------- */
setInterval(() => { for (const c of conns) { if (Date.now() - c.bucketT > 60000) { wsRaw(c, 0x9, Buffer.alloc(0)); c.bucketT = Date.now(); } } }, 25000).unref?.();
setInterval(() => { const now = Date.now(); for (const [ip, s] of ipHits) if (s.bannedUntil < now && now - s.t > 3600e3) ipHits.delete(ip); for (const [k, v] of loginFails) if (v.lockUntil < now && now - v.t > 3600e3) loginFails.delete(k); }, 600e3).unref?.();

server.listen(PORT, () => {
  const nets = os.networkInterfaces(); const addrs = [];
  for (const k in nets) for (const a of nets[k]) if (a.family === 'IPv4' && !a.internal) addrs.push(a.address);
  console.log('╔══════════════════════════════════════════════╗');
  console.log('║   《星海狼人杀》服务器 v2.0.0 · 20 人 · 25 职业 ║');
  console.log('╚══════════════════════════════════════════════╝');
  console.log('  本机访问：  http://localhost:' + PORT);
  addrs.forEach(a => console.log('  局域网访问：http://' + a + ':' + PORT));
  console.log('  首个注册的账号自动成为「作者」（可使用作者后台）。');
  console.log('  数据文件：' + DATA_FILE);
});
process.on('SIGINT', () => { try { fs.writeFileSync(DATA_FILE, JSON.stringify(DB)); } catch (e) { } process.exit(0); });
process.on('uncaughtException', e => console.error('[uncaught]', e.message));
process.on('unhandledRejection', e => console.error('[unhandled]', e && e.message));