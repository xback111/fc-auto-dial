// ==UserScript==
// @name         美团FC-可视化自定义批量外呼
// @namespace    http://tampermonkey.net/
// @version      110.3
// @description  更新内容：“8秒无通话响应”跳过改成“3秒无响应”跳过
// @author       张元庆
// @match        https://fc-ops.sankuai.com/*
// @grant        none
// @updateURL    https://gh-proxy.com/https://raw.githubusercontent.com/xback111/fc-auto-dial/main/fc-auto-dial.user.js
// @downloadURL  https://gh-proxy.com/https://raw.githubusercontent.com/xback111/fc-auto-dial/main/fc-auto-dial.user.js
// ==/UserScript==

(function () {
    'use strict';

    // =====================================================================
    // 配置区
    // =====================================================================
    const SCRIPT_VERSION = '110.3';

    // 在线更新源：指向你托管的 .user.js（GitHub raw / 私有静态站均可，需支持跨域）
    const UPDATE_URL = 'https://gh-proxy.com/https://raw.githubusercontent.com/xback111/fc-auto-dial/main/fc-auto-dial.user.js';


    function parseVer(v) {
        return String(v || '0').split('.').map(n => parseInt(n, 10) || 0);
    }
    function compareVer(a, b) {
        const x = parseVer(a), y = parseVer(b);
        const len = Math.max(x.length, y.length);
        for (let i = 0; i < len; i++) {
            const d = (x[i] || 0) - (y[i] || 0);
            if (d !== 0) return d > 0 ? 1 : -1;
        }
        return 0;
    }

    // =====================================================================
    // 在线更新检查
    // =====================================================================
    async function checkUpdate(silent) {
        const url = UPDATE_URL + '?t=' + Date.now();
        let text = '';
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            text = await res.text();
        } catch (e) {
            if (!silent) alert('检查更新失败：无法获取更新源\n' + UPDATE_URL + '\n\n' + (e && e.message ? e.message : e));
            return false;
        }

        const m = text.match(/@version\s+([\d.]+)/);
        if (!m) {
            if (!silent) alert('更新源格式异常：未找到 @version');
            return false;
        }
        const remoteVer = m[1];

        if (compareVer(remoteVer, SCRIPT_VERSION) <= 0) {
            if (!silent) alert(`已是最新版本\n当前版本：${SCRIPT_VERSION}`);
            return false;
        }

        const go = confirm(`发现新版本 ${remoteVer}\n当前版本：${SCRIPT_VERSION}\n\n点击确定将打开安装页，在 Tampermonkey 弹窗中再点「更新」即完成替换。`);
        if (!go) return false;

        // 交给 Tampermonkey 原生安装流程真正替换脚本文件
        window.open(UPDATE_URL, '_blank');
        alert('已打开安装页。若页面显示旧版本号，等 1 分钟后重试（raw 源有缓存）。');
        return true;
    }

    // =====================================================================
    // 主程序（已移除账号登录，直接启动）
    // =====================================================================
    (function boot() {
        if (window.__fc_booted__) return;
        window.__fc_booted__ = true;

        // ================= 0. 注入 CSS (呼吸灯、全屏遮罩) =================
        const style = document.createElement('style');
        style.innerHTML = `
            @keyframes breathe-green {
                0% { box-shadow: 0 0 4px #52c41a; opacity: 0.7; }
                50% { box-shadow: 0 0 10px #52c41a; opacity: 1; }
                100% { box-shadow: 0 0 4px #52c41a; opacity: 0.7; }
            }
            @keyframes breathe-red {
                0% { box-shadow: 0 0 4px #ff4d4f; opacity: 0.7; }
                50% { box-shadow: 0 0 10px #ff4d4f; opacity: 1; }
                100% { box-shadow: 0 0 4px #ff4d4f; opacity: 0.7; }
            }
            .dot-green {
                background-color: #52c41a !important;
                animation: breathe-green 1.5s infinite ease-in-out;
            }
            .dot-red {
                background-color: #ff4d4f !important;
                animation: breathe-red 1.5s infinite ease-in-out;
            }

            /* 全屏红色呼吸遮罩 */
            @keyframes red-overlay-breath {
                0% { background-color: rgba(255, 77, 79, 0.2); }
                50% { background-color: rgba(255, 77, 79, 0.6); }
                100% { background-color: rgba(255, 77, 79, 0.2); }
            }
            #redBreathOverlay {
                position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
                z-index: 999999999; pointer-events: none; display: none;
                animation: red-overlay-breath 2s infinite ease-in-out;
            }
        `;
        document.head.appendChild(style);

        // 插入全屏遮罩节点
        let overlay = document.createElement('div');
        overlay.id = 'redBreathOverlay';
        document.body.appendChild(overlay);

        // ================= 1. 状态持久化 =================
        let isRunning = localStorage.getItem('fc_auto_dial_running') === 'true';
        let savedTarget = localStorage.getItem('fc_auto_dial_target') || '本人';
        let targetRelation = ['本人', '其他', '本+其'].includes(savedTarget) ? savedTarget : '本人';
        let isWorkPhoneMode = localStorage.getItem('fc_is_workphone') === 'true';

        // 设置项状态
        let simCardPreference = localStorage.getItem('fc_sim_card_preference') || '1';
        let isRestMode = localStorage.getItem('fc_rest_mode') === 'true';
        let isAntiSleepMode = localStorage.getItem('fc_anti_sleep') === 'true';
        // 「系统+手机」联动：先系统外呼，挂机后自动转工作机外呼
        let isSystemPhoneMode = localStorage.getItem('fc_system_phone_mode') === 'true';

        let savedTop = localStorage.getItem('fc_panel_top') || '20px';
        let savedLeft = localStorage.getItem('fc_panel_left') || 'calc(100vw - 210px)';
        let isMinimized = localStorage.getItem('fc_panel_minimized') === 'true';

        let countBenRen = parseInt(localStorage.getItem('fc_count_benren')) || 0;
        let countOther = parseInt(localStorage.getItem('fc_count_other')) || 0;
        let countWorkPhone = parseInt(localStorage.getItem('fc_count_workphone')) || 0;

        // 安全解析：历史数据损坏时不能中断整个脚本启动
        let rawHistory = [];
        try {
            const _h = JSON.parse(localStorage.getItem('fc_amount_history'));
            if (Array.isArray(_h)) rawHistory = _h;
        } catch (e) {
            rawHistory = [];
            localStorage.removeItem('fc_amount_history');
        }
        let amountHistory = rawHistory.slice(-3);

        let isCalling = false;
        let panelHasAppeared = false;
        let dialStartTime = 0;
        let lastDialTime = 0;
        let isWaitingNextTask = false;
        let isProcessingWorkPhone = false;
        let isOtherBlocked = false;
        let targetButtonsList = [];
        let currentIndex = 0;
        let isListInitialized = false;
        let stepTrigger = false;
        let lastDialInfo = null;

        // 联动专用：记录刚通过系统外呼的案件，挂机后用它转工作机
        let pendingWorkItem = null;

        let lastQueryClickTime = 0;
        let lastAmountValue = null;

        // ================= 2. 创建 DOM 结构 =================
        let panel = document.createElement('div');
        panel.style.cssText = `
            position: fixed; top: ${savedTop}; left: ${savedLeft}; width: 190px;
            background: #fff; border: 1px solid #ccc; box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            padding: 10px; z-index: 999999; border-radius: 6px; font-family: sans-serif; font-size: 12px;
            user-select: none;
            display: ${isMinimized ? 'none' : 'block'};
        `;

        panel.innerHTML = `
            <div id="dragHeader" style="display: flex; justify-content: space-between; align-items: center; font-weight: bold; margin-bottom: 6px; color: #333; padding-bottom: 4px; border-bottom: 1px dashed #eee; cursor: move;">
                <div style="display: flex; align-items: center;">
                    <span id="mainTitle">🤖 批量外呼</span>
                    <span id="statusDot" style="width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background-color: #ff4d4f; margin-left: 6px;"></span>
                </div>
                <div style="display: flex; align-items: center;">
                    <span id="settingsBtn" style="cursor: pointer; padding: 0 6px; font-size: 16px; color: #666; line-height: 16px;" title="设置">⚙️</span>
                    <span id="minimizeBtn" style="cursor: pointer; padding: 0 6px; font-size: 22px; line-height: 16px; color: #999; font-weight: normal;" title="最小化">-</span>
                </div>
            </div>

            <div id="amountHistoryArea" style="font-size: 11px; margin-bottom: 6px; white-space: nowrap; display: flex; justify-content: center; align-items: center; width: 100%;">
                <span id="amountHistoryText" style="color: #888; overflow: hidden; text-overflow: ellipsis;">暂无</span>
            </div>

            <div id="statsArea" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; padding: 4px 2px; background: #e6f4ff; border-radius: 4px; color: #1677ff; font-weight: bold; font-size: 10px; cursor: pointer;" title="点击清零">
                <div style="flex: 1; text-align: center; white-space: nowrap;">本人:<span id="countBenRenUI">${countBenRen}</span></div>
                <div style="flex: 1; text-align: center; white-space: nowrap;">其他:<span id="countOtherUI">${countOther}</span></div>
                <div style="flex: 1; text-align: center; white-space: nowrap;">手机:<span id="countWorkPhoneUI">${countWorkPhone}</span></div>
            </div>

            <div style="display: flex; gap: 3px; margin-bottom: 8px;">
                <button id="btnBenRen" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">本人</button>
                <button id="btnOther" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">其他</button>
                <button id="btnAll" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">本+其</button>
                <button id="btnWorkPhone" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">工作机</button>
            </div>

            <div style="display: flex; gap: 4px; margin-bottom: 8px;">
                <button id="startBtn" style="flex: 1; padding: 6px 0; border: none; border-radius: 4px; cursor: pointer; color: #fff; background: #1677ff; transition: opacity 0.2s; font-size: 11px;">开始</button>
                <button id="pauseBtn" style="flex: 1; padding: 6px 0; border: none; border-radius: 4px; cursor: pointer; color: #fff; background: #ff4d4f; transition: opacity 0.2s; font-size: 11px;">暂停</button>
                <button id="btnNextStep" style="flex: 1; padding: 6px 0; border: none; border-radius: 4px; cursor: pointer; color: #fff; background: #fa8c16; transition: opacity 0.2s; font-size: 11px; display: none;">下一个</button>
            </div>

            <div id="statusLog" style="background: #f5f5f5; padding: 6px; border-radius: 4px; color: #555; height: 80px; overflow-y: auto; line-height: 1.4; font-size: 11px; cursor: default; user-select: text;">
                初始化...
            </div>

            <div id="settingsModal" style="display: none; position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.4); z-index: 10000000; justify-content: center; align-items: center;">
                <div style="background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.2); width: 250px; font-family: sans-serif;">
                    <div style="font-weight: bold; margin-bottom: 15px; color: #333; font-size: 14px; border-bottom: 1px solid #eee; padding-bottom: 8px;">设置</div>

                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <label style="color: #666; font-size: 13px;">默认外呼卡:</label>
                        <select id="simCardSelect" style="width: 70px; padding: 4px; border: 1px solid #ccc; border-radius: 4px; outline: none;">
                            <option value="1">卡1</option>
                            <option value="2">卡2</option>
                        </select>
                    </div>

                    <div style="display: flex; align-items: center; margin-bottom: 12px;">
                        <input type="checkbox" id="restModeCb" style="margin-right: 8px; cursor: pointer;">
                        <label for="restModeCb" style="color: #666; font-size: 13px; cursor: pointer;">休息模式</label>
                    </div>

                    <div style="display: flex; align-items: center; margin-bottom: 6px;">
                        <input type="checkbox" id="systemPhoneCb" style="margin-right: 8px; cursor: pointer;">
                        <label for="systemPhoneCb" style="color: #666; font-size: 13px; cursor: pointer;">系统+手机</label>
                    </div>
                    <div style="font-size: 11px; color: #aaa; line-height: 1.4; margin: 0 0 12px 22px;">需同时开启「工作机」。先系统外呼，挂机后自动转工作机外呼，完成后点「下一个」</div>

                    <div style="display: flex; align-items: center; margin-bottom: 14px;">
                        <input type="checkbox" id="antiSleepCb" style="margin-right: 8px; cursor: pointer;">
                        <label for="antiSleepCb" style="color: #666; font-size: 13px; cursor: pointer;">阻止系统休眠</label>
                    </div>

                    <div style="border-top: 1px dashed #eee; padding-top: 10px; margin-bottom: 12px;">
                        <button id="checkUpdateBtn" style="width: 100%; padding: 5px 0; border: 1px solid #b7eb8f; background: #f6ffed; color: #389e0d; border-radius: 4px; cursor: pointer; font-size: 12px;">检查更新（当前 v${SCRIPT_VERSION}）</button>
                    </div>

                    <div style="display: flex; justify-content: flex-end; gap: 10px;">
                        <button id="cancelSettingsBtn" style="padding: 6px 12px; border: 1px solid #ccc; background: #f5f5f5; border-radius: 4px; cursor: pointer; font-size: 13px;">取消</button>
                        <button id="saveSettingsBtn" style="padding: 6px 12px; border: none; background: #1677ff; color: #fff; border-radius: 4px; cursor: pointer; font-size: 13px;">确认</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(panel);

        let miniBall = document.createElement('div');
        miniBall.style.cssText = `
            position: fixed; top: ${savedTop}; left: ${savedLeft}; width: 44px; height: 44px;
            background: #1677ff; color: #fff; border-radius: 50%; box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            display: ${isMinimized ? 'flex' : 'none'}; justify-content: center; align-items: center;
            font-weight: bold; font-size: 18px; cursor: pointer; z-index: 999999; user-select: none;
        `;
        miniBall.innerText = '钱';
        document.body.appendChild(miniBall);

        const btnBenRen = document.getElementById('btnBenRen');
        const btnOther = document.getElementById('btnOther');
        const btnAll = document.getElementById('btnAll');
        const btnWorkPhone = document.getElementById('btnWorkPhone');
        const startBtn = document.getElementById('startBtn');
        const pauseBtn = document.getElementById('pauseBtn');
        const btnNextStep = document.getElementById('btnNextStep');
        const statusLog = document.getElementById('statusLog');
        const minimizeBtn = document.getElementById('minimizeBtn');
        const settingsBtn = document.getElementById('settingsBtn');
        const statsArea = document.getElementById('statsArea');
        const amountHistoryText = document.getElementById('amountHistoryText');
        const statusDot = document.getElementById('statusDot');

        const settingsModal = document.getElementById('settingsModal');
        const simCardSelect = document.getElementById('simCardSelect');
        const restModeCb = document.getElementById('restModeCb');
        const systemPhoneCb = document.getElementById('systemPhoneCb');
        const antiSleepCb = document.getElementById('antiSleepCb');
        const saveSettingsBtn = document.getElementById('saveSettingsBtn');
        const cancelSettingsBtn = document.getElementById('cancelSettingsBtn');
        const checkUpdateBtn = document.getElementById('checkUpdateBtn');

        const countBenRenUI = document.getElementById('countBenRenUI');
        const countOtherUI = document.getElementById('countOtherUI');
        const countWorkPhoneUI = document.getElementById('countWorkPhoneUI');

        const dragHeader = document.getElementById('dragHeader');

        // ================= 3. 辅助与拖拽逻辑 =================
        function updateCountUI() {
            countBenRenUI.innerText = countBenRen;
            countOtherUI.innerText = countOther;
            countWorkPhoneUI.innerText = countWorkPhone;

            if (amountHistory.length > 0) {
                let htmlStr = '';
                const displayArr = amountHistory.slice(-3);
                displayArr.forEach((val, index) => {
                    if (index === displayArr.length - 1) {
                        htmlStr += `<span style="color: #ff4d4f; font-weight: bold; font-size: 12px;">${val}</span>`;
                    } else {
                        htmlStr += `<span style="color: #888;">${val}</span>`;
                    }
                    if (index < displayArr.length - 1) {
                        htmlStr += `<span style="color: #ccc; margin: 0 3px; font-size: 10px;">→</span>`;
                    }
                });
                amountHistoryText.innerHTML = htmlStr;
            } else {
                amountHistoryText.innerText = '暂无';
            }
        }

        let currentDotColor = '';
        function updateDotStatus() {
            if (!statusDot) return;
            let lastQueryTime = parseInt(localStorage.getItem('fc_last_query_time')) || 0;
            let isRecent = (Date.now() - lastQueryTime) <= 20000;

            let targetColor = isRecent ? 'green' : 'red';
            if (currentDotColor !== targetColor) {
                currentDotColor = targetColor;
                statusDot.className = isRecent ? 'dot-green' : 'dot-red';
            }
        }

        // 空格键消除全屏遮罩（跨页同步清除）
        document.addEventListener('keydown', (e) => {
            if (e.code === 'Space' && overlay.style.display === 'block') {
                overlay.style.display = 'none';
                localStorage.setItem('fc_rest_alert_active', 'false');
            }
        });

        // 设置弹窗交互
        settingsBtn.addEventListener('click', () => {
            simCardSelect.value = simCardPreference;
            restModeCb.checked = isRestMode;
            systemPhoneCb.checked = isSystemPhoneMode;
            antiSleepCb.checked = isAntiSleepMode;
            settingsModal.style.display = 'flex';
        });

        cancelSettingsBtn.addEventListener('click', () => {
            settingsModal.style.display = 'none';
        });

        saveSettingsBtn.addEventListener('click', () => {
            simCardPreference = simCardSelect.value;
            isRestMode = restModeCb.checked;
            isSystemPhoneMode = systemPhoneCb.checked;
            isAntiSleepMode = antiSleepCb.checked;

            localStorage.setItem('fc_sim_card_preference', simCardPreference);
            localStorage.setItem('fc_rest_mode', isRestMode);
            localStorage.setItem('fc_system_phone_mode', isSystemPhoneMode);
            localStorage.setItem('fc_anti_sleep', isAntiSleepMode);

            settingsModal.style.display = 'none';
            log(`✅ 设置已保存`, 'green');

            if (isSystemPhoneMode) {
                if (isWorkPhoneMode) {
                    log(`🔗 系统+手机 已开启，联动生效`, '#52c41a');
                } else {
                    log(`ℹ️ 系统+手机 已开启，但未开「工作机」，暂不联动`, 'orange');
                }
            }
            // 通话或手机拨打过程中不能清空联动标记，否则挂机后不会转工作机
            if (!isCalling && !isProcessingWorkPhone) {
                pendingWorkItem = null;
            }

            if (isAntiSleepMode) {
                preventSystemSleep();
            }
        });

        // 检查更新
        checkUpdateBtn.addEventListener('click', async () => {
            checkUpdateBtn.disabled = true;
            const old = checkUpdateBtn.textContent;
            checkUpdateBtn.textContent = '检查中...';
            try {
                await checkUpdate(false);
            } finally {
                checkUpdateBtn.disabled = false;
                checkUpdateBtn.textContent = old;
            }
        });

        statsArea.addEventListener('click', () => {
            if (confirm('要将拨打次数和金额记录清零吗？')) {
                countBenRen = 0; countOther = 0; countWorkPhone = 0;
                amountHistory = [];
                localStorage.setItem('fc_count_benren', '0');
                localStorage.setItem('fc_count_other', '0');
                localStorage.setItem('fc_count_workphone', '0');
                localStorage.setItem('fc_amount_history', '[]');
                updateCountUI();
            }
        });

        minimizeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            panel.style.display = 'none';
            miniBall.style.display = 'flex';
            localStorage.setItem('fc_panel_minimized', 'true');
        });

        let ballDragStartX, ballDragStartY, ballInitialLeft, ballInitialTop;
        let isBallDragging = false, ballMoved = false;

        miniBall.addEventListener('mousedown', function (e) {
            isBallDragging = true; ballMoved = false;
            ballDragStartX = e.clientX; ballDragStartY = e.clientY;
            const rect = miniBall.getBoundingClientRect();
            ballInitialLeft = rect.left; ballInitialTop = rect.top;
            miniBall.style.left = ballInitialLeft + 'px'; miniBall.style.top = ballInitialTop + 'px';
            e.preventDefault();
        });

        document.addEventListener('mousemove', function (e) {
            if (!isBallDragging) return;
            const dx = e.clientX - ballDragStartX;
            const dy = e.clientY - ballDragStartY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) ballMoved = true;
            if (ballMoved) {
                let newLeft = ballInitialLeft + dx;
                let newTop = ballInitialTop + dy;
                const maxX = window.innerWidth - miniBall.offsetWidth;
                const maxY = window.innerHeight - miniBall.offsetHeight;
                if (newLeft < 0) newLeft = 0; if (newTop < 0) newTop = 0;
                if (newLeft > maxX) newLeft = maxX; if (newTop > maxY) newTop = maxY;
                miniBall.style.left = newLeft + 'px'; miniBall.style.top = newTop + 'px';
                panel.style.left = newLeft + 'px'; panel.style.top = newTop + 'px';
            }
        });

        document.addEventListener('mouseup', function () {
            if (isBallDragging) {
                isBallDragging = false;
                if (ballMoved) {
                    localStorage.setItem('fc_panel_left', miniBall.style.left);
                    localStorage.setItem('fc_panel_top', miniBall.style.top);
                } else {
                    miniBall.style.display = 'none';
                    panel.style.display = 'block';
                    localStorage.setItem('fc_panel_minimized', 'false');
                }
            }
        });

        let isDragging = false, dragStartX, dragStartY, initialLeft, initialTop;
        dragHeader.addEventListener('mousedown', function (e) {
            if (e.target.id === 'minimizeBtn' || e.target.id === 'settingsBtn' || e.target.id === 'statusDot') return;
            isDragging = true;
            dragStartX = e.clientX; dragStartY = e.clientY;
            const rect = panel.getBoundingClientRect();
            initialLeft = rect.left; initialTop = rect.top;
            panel.style.left = initialLeft + 'px'; panel.style.top = initialTop + 'px';
            e.preventDefault();
        });

        document.addEventListener('mousemove', function (e) {
            if (!isDragging) return;
            e.preventDefault();
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            let newLeft = initialLeft + dx, newTop = initialTop + dy;
            const maxX = window.innerWidth - panel.offsetWidth;
            const maxY = window.innerHeight - panel.offsetHeight;
            if (newLeft < 0) newLeft = 0; if (newTop < 0) newTop = 0;
            if (newLeft > maxX) newLeft = maxX; if (newTop > maxY) newTop = maxY;
            panel.style.left = newLeft + 'px'; panel.style.top = newTop + 'px';
            miniBall.style.left = newLeft + 'px'; miniBall.style.top = newTop + 'px';
        });

        document.addEventListener('mouseup', function () {
            if (isDragging) {
                isDragging = false;
                localStorage.setItem('fc_panel_left', panel.style.left);
                localStorage.setItem('fc_panel_top', panel.style.top);
            }
        });

        // ================= 4. 业务逻辑 =================
        // 联动是否实际生效：设置里开了「系统+手机」且主界面开了「工作机」
        function canLink() {
            return isSystemPhoneMode && isWorkPhoneMode;
        }

        function updateRelationUI() {
            const setStyle = (btn, active) => {
                btn.style.background = active ? '#1677ff' : '#f5f5f5';
                btn.style.color = active ? '#fff' : '#333';
                btn.style.borderColor = active ? '#1677ff' : '#ddd';
            };
            setStyle(btnBenRen, targetRelation === '本人');
            setStyle(btnOther, targetRelation === '其他');
            setStyle(btnAll, targetRelation === '本+其');

            btnWorkPhone.style.background = isWorkPhoneMode ? '#52c41a' : '#f5f5f5';
            btnWorkPhone.style.color = isWorkPhoneMode ? '#fff' : '#333';
            btnWorkPhone.style.borderColor = isWorkPhoneMode ? '#52c41a' : '#ddd';

            if (isWorkPhoneMode) {
                btnNextStep.style.display = 'block';
            } else {
                btnNextStep.style.display = 'none';
                stepTrigger = false;
            }
        }

        function updateButtonUI() {
            if (isRunning) {
                startBtn.disabled = true; startBtn.style.opacity = '0.5'; startBtn.style.cursor = 'not-allowed';
                pauseBtn.disabled = false; pauseBtn.style.opacity = '1'; pauseBtn.style.cursor = 'pointer';
                miniBall.style.background = '#52c41a';
            } else {
                startBtn.disabled = false; startBtn.style.opacity = '1'; startBtn.style.cursor = 'pointer';
                pauseBtn.disabled = true; pauseBtn.style.opacity = '0.5'; pauseBtn.style.cursor = 'not-allowed';
                miniBall.style.background = '#1677ff';
            }
        }

        function log(text, color = '#555') {
            console.log(`【外呼控制台】${text}`);
            statusLog.innerHTML += `<div style="color: ${color}; margin-bottom: 2px;">${text}</div>`;
            if (statusLog.children.length > 30) statusLog.removeChild(statusLog.firstElementChild);
            statusLog.scrollTop = statusLog.scrollHeight;
        }

        function simulateRealClick(element) {
            if (!element) return;
            try {
                const rect = element.getBoundingClientRect();
                const x = rect.left + rect.width / 2;
                const y = rect.top + rect.height / 2;

                const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };

                element.dispatchEvent(new MouseEvent('mousedown', opts));
                element.dispatchEvent(new MouseEvent('mouseup', opts));
                element.dispatchEvent(new MouseEvent('click', opts));
            } catch (e) { }
        }

        function isElementClickable(btn) {
            if (!btn) return false;
            if (btn.disabled) return false;
            const className = btn.className || '';
            if (className.includes('disabled') || className.includes('mtd-btn-disabled')) return false;
            const style = window.getComputedStyle(btn);
            if (style.pointerEvents === 'none') return false;
            if (parseFloat(style.opacity) < 0.5) return false;
            return true;
        }

        function checkVisibleCallingPanel() {
            if (document.body.innerText.includes('置忙')) return false;

            // 只扫描可能承载按钮文案的节点，避免每 500ms 遍历全页元素导致卡顿
            const elements = document.querySelectorAll('button, [role="button"], a, span, div');
            for (let el of elements) {
                if (el.children.length === 0) {
                    const text = el.textContent.trim();
                    if (text === '挂断' || text === '振铃中') {
                        const rect = el.getBoundingClientRect();
                        if (rect.width > 0 && rect.height > 0) {
                            return true;
                        }
                    }
                }
            }
            return false;
        }

        // 识别并跳过云手机按钮
        function hoverWorkPhoneIcon(targetRow) {
            let icons = targetRow.querySelectorAll('i.mtdicon-phone');
            if (icons.length === 0) {
                icons = document.querySelectorAll('i.mtdicon-phone');
            }

            for (let i = icons.length - 1; i >= 0; i--) {
                const icon = icons[i];
                const rect = icon.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                    const el = icon.parentElement || icon;

                    // 识别并跳过云手机按钮
                    let isCloud = false;
                    let checkNodes = [icon, el, el.parentElement];
                    for (let node of checkNodes) {
                        if (!node) continue;
                        if ((node.innerText || '').includes('云') ||
                            (node.getAttribute && (node.getAttribute('title') || '').includes('云')) ||
                            (node.innerHTML || '').includes('云')) {
                            isCloud = true;
                            break;
                        }
                        const cls = (node.className && node.className.toString()) || '';
                        if (cls.includes('cloud') || cls.includes('yun')) {
                            isCloud = true;
                            break;
                        }
                    }

                    if (isCloud) {
                        continue;
                    }

                    const events = ['mouseover', 'mouseenter', 'mousemove', 'pointerover', 'pointerenter'];
                    events.forEach(evType => {
                        const event = evType.startsWith('pointer') ?
                            new PointerEvent(evType, { bubbles: true, cancelable: true, view: window }) :
                            new MouseEvent(evType, { bubbles: true, cancelable: true, view: window });
                        el.dispatchEvent(event);
                    });
                    return true;
                }
            }
            return false;
        }

        function waitAndClickCard1(attempt = 1) {
            if (attempt > 15) {
                log(`⚠️ 等了7.5秒未找到任何卡，脚本暂停`, 'red');
                isProcessingWorkPhone = false;
                isRunning = false;
                updateButtonUI();
                return;
            }

            let targetCard = null;
            let fallbackCard = null;

            const simTexts = document.querySelectorAll('.sim-card-text');
            for (let el of simTexts) {
                if (el.getBoundingClientRect().width === 0) continue;

                let container = el;
                for (let i = 0; i < 3; i++) {
                    if (!container) break;
                    const style = window.getComputedStyle(container);
                    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent') {
                        break;
                    }
                    container = container.parentElement;
                }
                if (!container) container = el.parentElement || el;

                if (!fallbackCard) fallbackCard = container;

                const txt = container.innerText || '';
                const innerHTML = container.innerHTML;

                if (simCardPreference === '1') {
                    if (txt.match(/^1\s*[\d*]{11}/) || txt.includes('卡1') || innerHTML.includes('>1<')) {
                        targetCard = container;
                        break;
                    }
                } else if (simCardPreference === '2') {
                    if (txt.match(/^2\s*[\d*]{11}/) || txt.includes('卡2') || innerHTML.includes('>2<')) {
                        targetCard = container;
                        break;
                    }
                }
            }

            if (!targetCard && fallbackCard) {
                targetCard = fallbackCard;
            }

            if (targetCard) {
                let finalCardNum = '';
                const targetTxt = targetCard.innerText || '';
                const targetHtml = targetCard.innerHTML;

                if (targetTxt.match(/^1\s*[\d*]{11}/) || targetTxt.includes('卡1') || targetHtml.includes('>1<')) {
                    finalCardNum = '1';
                } else if (targetTxt.match(/^2\s*[\d*]{11}/) || targetTxt.includes('卡2') || targetHtml.includes('>2<')) {
                    finalCardNum = '2';
                } else {
                    const spans = targetCard.querySelectorAll('span');
                    for (let sp of spans) {
                        let v = sp.innerText.trim();
                        if (v === '1' || v === '2') { finalCardNum = v; break; }
                    }
                }
                if (!finalCardNum) finalCardNum = simCardPreference;

                log(`📞 找到卡${finalCardNum}，点击拨打！`, 'green');
                simulateRealClick(targetCard);

                const item = targetButtonsList[currentIndex - 1];
                if (item) {
                    lastDialInfo = { type: item.type, mode: 'work' };
                }

                countWorkPhone++;
                localStorage.setItem('fc_count_workphone', countWorkPhone);
                updateCountUI();

                log(`✅ 手机已拨出请手动操作，完成后点「下一个」`, 'orange');
                isProcessingWorkPhone = false;
                isRunning = false;
                updateButtonUI();
            } else {
                setTimeout(() => waitAndClickCard1(attempt + 1), 500);
            }
        }

        // 触发工作机外呼（联动第二阶段与纯工作机模式共用）
        function dialByWorkPhone(item) {
            isProcessingWorkPhone = true;
            log(`🎯 通过手机拨打 (${item.type})...`, 'green');

            if (item.row) simulateRealClick(item.row);

            setTimeout(() => {
                let success = hoverWorkPhoneIcon(item.row);
                if (success) {
                    setTimeout(() => {
                        waitAndClickCard1();
                    }, 1000);
                } else {
                    log(`⚠️ 未找到工作机图标，该号码手机外呼已跳过；可点「下一个」继续`, 'red');
                    isProcessingWorkPhone = false;
                    isRunning = false; updateButtonUI();
                }
            }, 500);
        }

        function scanTargetButtons() {
            targetButtonsList = [];
            const rows = document.querySelectorAll('tr, .mtd-table-row');

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                let rowText = row.innerText || '';
                row.querySelectorAll('input, select').forEach(input => {
                    if (input.value) rowText += ' ' + input.value;
                });

                let type = '其他';
                if (rowText.includes('本人')) type = '本人';

                let match = false;
                if (targetRelation === '本人' && type === '本人') match = true;
                else if (targetRelation === '其他' && type !== '本人') match = true;
                else if (targetRelation === '本+其') match = true;

                if (match) {
                    const callBtn = row.querySelector('button.case-detail-contact-system-call');
                    if (callBtn && isElementClickable(callBtn)) {
                        if (!targetButtonsList.some(item => item.btn === callBtn)) {
                            targetButtonsList.push({ btn: callBtn, type: type, row: row });
                        }
                    }
                }
            }

            // 选择"本+其"模式时强制排序，让"本人"优先于"其他"
            if (targetRelation === '本+其') {
                targetButtonsList.sort((a, b) => {
                    if (a.type === '本人' && b.type !== '本人') return -1;
                    if (a.type !== '本人' && b.type === '本人') return 1;
                    return 0;
                });
            }

            currentIndex = 0;
            pendingWorkItem = null;
            isListInitialized = true;

            if (targetButtonsList.length > 0) {
                log(`📋 盘点: ${targetButtonsList.length} 个可拨号码`, 'green');
                if (isWorkPhoneMode && isRunning && currentIndex === 0 && !canLink()) {
                    stepTrigger = true;
                }
            } else {
                log(`📋 本页无【${targetRelation}】可拨号码`, 'orange');
                log(`⏩ 自动切下一任务`, 'blue');
                isWaitingNextTask = true;
                setTimeout(clickNextTask, 1500);
            }
        }

        function clickNextTask() {
            const allElements = document.querySelectorAll('*');
            let found = false;

            for (let el of allElements) {
                if (el.children.length === 0 && el.textContent.trim() === '下一任务') {
                    log("🔍 寻找并点击下一任务", 'green');
                    simulateRealClick(el);
                    found = true;

                    isWaitingNextTask = true;
                    isListInitialized = false;
                    targetButtonsList = [];
                    currentIndex = 0;
                    isCalling = false;
                    panelHasAppeared = false;
                    stepTrigger = false;
                    isOtherBlocked = false;
                    lastDialInfo = null;
                    pendingWorkItem = null;

                    setTimeout(() => { isWaitingNextTask = false; }, 3000);
                    return;
                }
            }
            if (!found) log("⚠️ 未找到“下一任务”", 'orange');
        }

        const switchMode = (mode) => {
            if (targetRelation === mode) return;
            targetRelation = mode;
            localStorage.setItem('fc_auto_dial_target', targetRelation);
            updateRelationUI();
            isListInitialized = false;
            isOtherBlocked = false;
            pendingWorkItem = null;
            log(`切换目标：【${targetRelation}】`, 'blue');
        };

        btnBenRen.addEventListener('click', () => switchMode('本人'));
        btnOther.addEventListener('click', () => switchMode('其他'));
        btnAll.addEventListener('click', () => switchMode('本+其'));

        btnWorkPhone.addEventListener('click', () => {
            isWorkPhoneMode = !isWorkPhoneMode;
            localStorage.setItem('fc_is_workphone', isWorkPhoneMode);
            updateRelationUI();
            log(`工作机模式：${isWorkPhoneMode ? '开启' : '关闭'}`, isWorkPhoneMode ? '#52c41a' : '#555');
            isListInitialized = false;
            pendingWorkItem = null;

            if (isSystemPhoneMode) {
                if (isWorkPhoneMode) log(`🔗 系统+手机联动生效`, '#52c41a');
                else log(`ℹ️ 已关闭工作机，联动暂停`, 'orange');
            }
        });

        btnNextStep.addEventListener('click', () => {
            if (!isWorkPhoneMode) return;
            if (isProcessingWorkPhone) return;

            if (!isListInitialized) {
                log("⏳ 正在盘点，请稍后...", 'orange');
                return;
            }

            let hasRemaining = false;
            for (let i = currentIndex; i < targetButtonsList.length; i++) {
                if (isOtherBlocked && targetButtonsList[i].type !== '本人') continue;
                hasRemaining = true;
                break;
            }

            if (!hasRemaining) {
                log(`✅ 号码已打完，自动切换`, 'orange');
                isWaitingNextTask = true;
                setTimeout(clickNextTask, 1000);
                return;
            }

            pendingWorkItem = null;
            isRunning = true;
            stepTrigger = true;
            updateButtonUI();
            log(`👉 触发下一个案件...`, 'blue');
        });

        startBtn.addEventListener('click', () => {
            isRunning = true;
            localStorage.setItem('fc_auto_dial_running', 'true');
            updateButtonUI();
            statusLog.innerHTML = '';
            isListInitialized = false;
            isCalling = false;
            panelHasAppeared = false;
            isProcessingWorkPhone = false;
            isOtherBlocked = false;
            lastDialInfo = null;
            pendingWorkItem = null;

            // 联动模式无需单步触发；纯工作机模式仍用 stepTrigger
            stepTrigger = (isWorkPhoneMode && !isSystemPhoneMode) ? true : false;

            log(`✅ 运行目标：${targetRelation} | 工作机：${isWorkPhoneMode ? '是' : '否'} | 系统+手机：${isSystemPhoneMode ? '是' : '否'}`, 'green');
            if (canLink()) {
                log(`🔗 联动已生效：先系统外呼 → 挂机后自动转工作机 → 完成后点「下一个」`, '#52c41a');
            }
        });

        pauseBtn.addEventListener('click', () => {
            isRunning = false;
            localStorage.setItem('fc_auto_dial_running', 'false');
            updateButtonUI();
            pendingWorkItem = null;
            log("🛑 已暂停。", 'red');
        });

        updateButtonUI();
        updateRelationUI();
        updateCountUI();
        if (isRunning) log(`🔄 运行目标：${targetRelation}`, 'green');
        else log("等待运行...");

        // ================= 5. 多线程后台定时器 (Web Worker) =================
        window.addEventListener('storage', (e) => {
            if (e.key === 'fc_amount_history') {
                let raw = [];
                try {
                    raw = JSON.parse(e.newValue) || [];
                } catch (err) {
                    raw = [];
                }
                if (!Array.isArray(raw)) raw = [];
                amountHistory = raw.slice(-3);
                updateCountUI();
            }
            if (e.key === 'fc_last_query_time') {
                updateDotStatus();
            }
            // 跨页面同步休息模式告警状态
            if (e.key === 'fc_rest_alert_active') {
                if (e.newValue === 'true') {
                    overlay.style.display = 'block';
                } else {
                    overlay.style.display = 'none';
                }
            }
        });

        // 初始化时检查一次告警状态
        if (localStorage.getItem('fc_rest_alert_active') === 'true') {
            overlay.style.display = 'block';
        }

        setInterval(updateDotStatus, 1000);

        let wakeLock = null;
        async function preventSystemSleep() {
            if (!isAntiSleepMode) return;
            try {
                if ('wakeLock' in navigator) {
                    wakeLock = await navigator.wakeLock.request('screen');
                }
            } catch (err) { }
        }

        setInterval(() => {
            if (!isAntiSleepMode) return;
            if ('wakeLock' in navigator && !wakeLock) preventSystemSleep();
            try {
                const evt = new MouseEvent('mousemove', { clientX: Math.random() * 10, clientY: Math.random() * 10, bubbles: true });
                document.dispatchEvent(evt);
            } catch (e) { }
        }, 60000);

        document.addEventListener('visibilitychange', async () => {
            if (document.visibilityState === 'visible' && isAntiSleepMode) preventSystemSleep();
        });

        const workerCode = `
            setInterval(() => {
                postMessage('tick');
            }, 2000);
        `;
        const blob = new Blob([workerCode], { type: 'application/javascript' });
        const worker = new Worker(URL.createObjectURL(blob));

        worker.onmessage = () => {
            if (!window.location.href.includes('/expenses/collect/manage/settle')) return;

            let amountInput = null;
            const inputs = document.querySelectorAll('input');
            for (let el of inputs) {
                if (el.offsetWidth === 0 || el.offsetHeight === 0) continue;
                let parent = el.parentElement;
                for (let i = 0; i < 3; i++) {
                    if (!parent) break;
                    const pText = parent.innerText || parent.textContent || '';
                    if (pText.includes('还款金额') || pText.includes('款金额')) {
                        amountInput = el;
                        break;
                    }
                    parent = parent.parentElement;
                }
                if (amountInput) break;
            }
            if (!amountInput) {
                for (let el of inputs) {
                    if (el.offsetWidth === 0 || el.offsetHeight === 0) continue;
                    let val = el.value.trim();
                    if (val.match(/^\d+(\.\d{1,2})?$/) && parseFloat(val) >= 0) {
                        let parent = el.parentElement;
                        if (parent && (parent.innerText.includes('金额') || el.className.includes('amount'))) {
                            amountInput = el;
                            break;
                        }
                    }
                }
            }

            if (amountInput) {
                let currentVal = amountInput.value.trim();
                if (currentVal !== lastAmountValue) {
                    if (currentVal !== '') {
                        if (amountHistory[amountHistory.length - 1] !== currentVal) {
                            amountHistory.push(currentVal);
                            amountHistory = amountHistory.slice(-3);
                            localStorage.setItem('fc_amount_history', JSON.stringify(amountHistory));
                            updateCountUI();

                            // 休息模式：金额变动时，触发跨页面告警
                            if (isRestMode) {
                                localStorage.setItem('fc_rest_alert_active', 'true');
                            }
                        }
                    }
                    lastAmountValue = currentVal;
                }
            }

            if (Date.now() - lastQueryClickTime > 10000) {
                lastQueryClickTime = Date.now();

                let hasYuqi = false;
                let hasBufen = false;
                document.querySelectorAll('.ant-select-selection-item').forEach(item => {
                    let text = item.innerText.trim();
                    if (text.includes('逾期还清')) hasYuqi = true;
                    if (text.includes('部分还款')) hasBufen = true;
                });

                if (!hasYuqi || !hasBufen) {
                    let selectBox = document.querySelector('.ant-select-selector');
                    if (selectBox) {
                        simulateRealClick(selectBox);
                        setTimeout(() => {
                            let options = document.querySelectorAll('.ant-select-item-option-content');
                            for (let opt of options) {
                                let text = opt.innerText.trim();
                                if ((text === '逾期还清' && !hasYuqi) || (text === '部分还款' && !hasBufen)) {
                                    simulateRealClick(opt);
                                    break;
                                }
                            }
                            document.body.click();
                        }, 500);
                    }
                }

                let queryBtn = null;
                const allBtns = document.querySelectorAll('button, a, .ant-btn');
                for (let btn of allBtns) {
                    if (btn.offsetWidth === 0 || btn.offsetHeight === 0) continue;
                    if (btn.innerText && btn.innerText.replace(/\s/g, '') === '查询') {
                        queryBtn = btn;
                        break;
                    }
                    if (btn.textContent && btn.textContent.replace(/\s/g, '') === '查询') {
                        queryBtn = btn;
                        break;
                    }
                }

                if (queryBtn) {
                    simulateRealClick(queryBtn);
                    localStorage.setItem('fc_last_query_time', Date.now());
                    updateDotStatus();
                }
            }
        };

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                lastQueryClickTime = 0;
                updateDotStatus();
            }
        });

        // ================= 6. 核心引擎 (外呼部分) =================
        setInterval(() => {
            const bodyText = document.body.innerText || document.body.textContent || '';

            const isBlocked = bodyText.includes('本人未失联') ||
                bodyText.includes('优先拨打本人电话') ||
                bodyText.includes('超过优先级频次限制') ||
                bodyText.includes('超过频次限制');

            if (isBlocked) {
                if (!isWaitingNextTask) {
                    if (lastDialInfo) {
                        if (lastDialInfo.mode === 'work') {
                            countWorkPhone = Math.max(0, countWorkPhone - 1);
                            localStorage.setItem('fc_count_workphone', countWorkPhone);
                        } else if (lastDialInfo.mode === 'normal') {
                            if (lastDialInfo.type === '本人') {
                                countBenRen = Math.max(0, countBenRen - 1);
                                localStorage.setItem('fc_count_benren', countBenRen);
                            } else {
                                countOther = Math.max(0, countOther - 1);
                                localStorage.setItem('fc_count_other', countOther);
                            }
                        }
                        updateCountUI();
                        lastDialInfo = null;
                    }

                    log(`⛔ 系统拦截，自动切换`, 'red');
                    isRunning = false;
                    isCalling = false;
                    isProcessingWorkPhone = false;
                    isWaitingNextTask = true;
                    pendingWorkItem = null;
                    clickNextTask();
                }
                return;
            }

            if (isProcessingWorkPhone) return;

            if (bodyText.includes('当前队列已完成') || bodyText.includes('工作队列已完成')) {
                if (isRunning) {
                    isRunning = false;
                    localStorage.setItem('fc_auto_dial_running', 'false');
                    updateButtonUI();
                    log("🛑 当前工作已完成，脚本停止。", 'red');
                }
                return;
            }

            if (!isRunning || isWaitingNextTask) return;

            const hasPanel = checkVisibleCallingPanel();

            if (!isListInitialized) {
                const allCallBtns = document.querySelectorAll('button.case-detail-contact-system-call');
                if (allCallBtns.length > 0) scanTargetButtons();
                return;
            }

            if (isCalling) {
                if (hasPanel) {
                    if (!panelHasAppeared) {
                        panelHasAppeared = true;
                        lastDialInfo = null;
                        log("📞 通话中...", 'blue');
                    }
                } else {
                    if (panelHasAppeared) {
                        log("📴 已挂机", 'blue');
                        isCalling = false;
                        panelHasAppeared = false;
                        lastDialTime = Date.now();

                        // 联动：系统外呼挂机后，自动转工作机外呼同一案件
                        if (canLink() && pendingWorkItem) {
                            const it = pendingWorkItem;
                            pendingWorkItem = null;
                            log(`📱 系统外呼结束，自动转工作机外呼（${it.type}）`, '#722ed1');
                            dialByWorkPhone(it);
                        }
                    } else {
                        if (Date.now() - dialStartTime > 3000) {
                            log("⚠️ 3秒无通话响应，跳过", 'orange');
                            isCalling = false;
                            lastDialTime = Date.now();

                            // 联动：系统外呼无响应时也转工作机，保证案件不被漏掉
                            if (canLink() && pendingWorkItem) {
                                const it = pendingWorkItem;
                                pendingWorkItem = null;
                                log(`📱 系统外呼无响应，直接转工作机外呼（${it.type}）`, '#722ed1');
                                dialByWorkPhone(it);
                            }
                        }
                    }
                }
                return;
            }

            if (!isCalling) {
                if (Date.now() - lastDialTime < 1000) return;

                if (currentIndex >= targetButtonsList.length) {
                    if (isWorkPhoneMode) {
                        return;
                    } else {
                        log(`✅ 已打完，切下一任务`, 'orange');
                        isWaitingNextTask = true;
                        setTimeout(clickNextTask, 1000);
                    }
                    return;
                }

                const item = targetButtonsList[currentIndex];
                if (item) {
                    if (isOtherBlocked && item.type !== '本人') {
                        log(`⏩ 跳过被拦截的号码`, '#888');
                        currentIndex++;
                        return;
                    }

                    const nextBtn = item.btn;
                    if (!document.body.contains(nextBtn)) {
                        currentIndex++;
                        return;
                    }

                    // ---------- 联动模式：第一阶段走系统外呼 ----------
                    if (canLink()) {
                        if (!isElementClickable(nextBtn)) {
                            currentIndex++;
                            return;
                        }
                        log(`🎯 联动-系统外呼 第 ${currentIndex + 1}/${targetButtonsList.length} 个 (${item.type})`, 'green');
                        simulateRealClick(nextBtn);

                        lastDialInfo = { type: item.type, mode: 'normal' };

                        if (item.type === '本人') {
                            countBenRen++;
                            localStorage.setItem('fc_count_benren', countBenRen);
                        } else {
                            countOther++;
                            localStorage.setItem('fc_count_other', countOther);
                        }
                        updateCountUI();

                        pendingWorkItem = item;
                        isCalling = true;
                        panelHasAppeared = false;
                        dialStartTime = Date.now();
                        currentIndex++;
                        return;
                    }

                    // ---------- 纯工作机模式 ----------
                    if (isWorkPhoneMode) {
                        if (!stepTrigger) return;

                        currentIndex++;
                        stepTrigger = false;
                        dialByWorkPhone(item);
                        return;
                    }

                    // ---------- 纯系统外呼模式 ----------
                    if (!isElementClickable(nextBtn)) {
                        currentIndex++;
                        return;
                    }

                    log(`🎯 拨打第 ${currentIndex + 1}/${targetButtonsList.length} 个 (${item.type})`, 'green');
                    simulateRealClick(nextBtn);

                    lastDialInfo = { type: item.type, mode: 'normal' };

                    if (item.type === '本人') {
                        countBenRen++;
                        localStorage.setItem('fc_count_benren', countBenRen);
                    } else {
                        countOther++;
                        localStorage.setItem('fc_count_other', countOther);
                    }
                    updateCountUI();

                    isCalling = true;
                    panelHasAppeared = false;
                    dialStartTime = Date.now();
                    currentIndex++;
                }
            }

        }, 500);
    })();
})();
// ==UserScript==
// @name         美团FC-可视化自定义批量外呼
// @namespace    http://tampermonkey.net/
// @version      109.9
// @description  改为原生替换式更新，修复更新只生效一次
// @match        https://fc-ops.sankuai.com/*
// @grant        none
// @updateURL    https://gh-proxy.com/https://raw.githubusercontent.com/xback111/fc-auto-dial/main/fc-auto-dial.user.js
// @downloadURL  https://gh-proxy.com/https://raw.githubusercontent.com/xback111/fc-auto-dial/main/fc-auto-dial.user.js
// ==/UserScript==

(function () {
    'use strict';

    // =====================================================================
    // 配置区
    // =====================================================================
    const SCRIPT_VERSION = '109.9';

    // 在线更新源：指向你托管的 .user.js（GitHub raw / 私有静态站均可，需支持跨域）
    const UPDATE_URL = 'https://gh-proxy.com/https://raw.githubusercontent.com/xback111/fc-auto-dial/main/fc-auto-dial.user.js';


    function parseVer(v) {
        return String(v || '0').split('.').map(n => parseInt(n, 10) || 0);
    }
    function compareVer(a, b) {
        const x = parseVer(a), y = parseVer(b);
        const len = Math.max(x.length, y.length);
        for (let i = 0; i < len; i++) {
            const d = (x[i] || 0) - (y[i] || 0);
            if (d !== 0) return d > 0 ? 1 : -1;
        }
        return 0;
    }

    // =====================================================================
    // 在线更新检查
    // =====================================================================
    async function checkUpdate(silent) {
        const url = UPDATE_URL + '?t=' + Date.now();
        let text = '';
        try {
            const res = await fetch(url, { cache: 'no-store' });
            if (!res.ok) throw new Error('HTTP ' + res.status);
            text = await res.text();
        } catch (e) {
            if (!silent) alert('检查更新失败：无法获取更新源\n' + UPDATE_URL + '\n\n' + (e && e.message ? e.message : e));
            return false;
        }

        const m = text.match(/@version\s+([\d.]+)/);
        if (!m) {
            if (!silent) alert('更新源格式异常：未找到 @version');
            return false;
        }
        const remoteVer = m[1];

        if (compareVer(remoteVer, SCRIPT_VERSION) <= 0) {
            if (!silent) alert(`已是最新版本\n当前版本：${SCRIPT_VERSION}`);
            return false;
        }

        const go = confirm(`发现新版本 ${remoteVer}\n当前版本：${SCRIPT_VERSION}\n\n点击确定将打开安装页，在 Tampermonkey 弹窗中再点「更新」即完成替换。`);
        if (!go) return false;

        // 交给 Tampermonkey 原生安装流程真正替换脚本文件
        window.open(UPDATE_URL, '_blank');
        alert('已打开安装页。若页面显示旧版本号，等 1 分钟后重试（raw 源有缓存）。');
        return true;
    }

    // =====================================================================
    // 主程序（已移除账号登录，直接启动）
    // =====================================================================
    (function boot() {
        if (window.__fc_booted__) return;
        window.__fc_booted__ = true;

        // ================= 0. 注入 CSS (呼吸灯、全屏遮罩) =================
        const style = document.createElement('style');
        style.innerHTML = `
            @keyframes breathe-green {
                0% { box-shadow: 0 0 4px #52c41a; opacity: 0.7; }
                50% { box-shadow: 0 0 10px #52c41a; opacity: 1; }
                100% { box-shadow: 0 0 4px #52c41a; opacity: 0.7; }
            }
            @keyframes breathe-red {
                0% { box-shadow: 0 0 4px #ff4d4f; opacity: 0.7; }
                50% { box-shadow: 0 0 10px #ff4d4f; opacity: 1; }
                100% { box-shadow: 0 0 4px #ff4d4f; opacity: 0.7; }
            }
            .dot-green {
                background-color: #52c41a !important;
                animation: breathe-green 1.5s infinite ease-in-out;
            }
            .dot-red {
                background-color: #ff4d4f !important;
                animation: breathe-red 1.5s infinite ease-in-out;
            }

            /* 全屏红色呼吸遮罩 */
            @keyframes red-overlay-breath {
                0% { background-color: rgba(255, 77, 79, 0.2); }
                50% { background-color: rgba(255, 77, 79, 0.6); }
                100% { background-color: rgba(255, 77, 79, 0.2); }
            }
            #redBreathOverlay {
                position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
                z-index: 999999999; pointer-events: none; display: none;
                animation: red-overlay-breath 2s infinite ease-in-out;
            }
        `;
        document.head.appendChild(style);

        // 插入全屏遮罩节点
        let overlay = document.createElement('div');
        overlay.id = 'redBreathOverlay';
        document.body.appendChild(overlay);

        // ================= 1. 状态持久化 =================
        let isRunning = localStorage.getItem('fc_auto_dial_running') === 'true';
        let savedTarget = localStorage.getItem('fc_auto_dial_target') || '本人';
        let targetRelation = ['本人', '其他', '本+其'].includes(savedTarget) ? savedTarget : '本人';
        let isWorkPhoneMode = localStorage.getItem('fc_is_workphone') === 'true';

        // 设置项状态
        let simCardPreference = localStorage.getItem('fc_sim_card_preference') || '1';
        let isRestMode = localStorage.getItem('fc_rest_mode') === 'true';
        let isAntiSleepMode = localStorage.getItem('fc_anti_sleep') === 'true';
        // 「系统+手机」联动：先系统外呼，挂机后自动转工作机外呼
        let isSystemPhoneMode = localStorage.getItem('fc_system_phone_mode') === 'true';

        let savedTop = localStorage.getItem('fc_panel_top') || '20px';
        let savedLeft = localStorage.getItem('fc_panel_left') || 'calc(100vw - 210px)';
        let isMinimized = localStorage.getItem('fc_panel_minimized') === 'true';

        let countBenRen = parseInt(localStorage.getItem('fc_count_benren')) || 0;
        let countOther = parseInt(localStorage.getItem('fc_count_other')) || 0;
        let countWorkPhone = parseInt(localStorage.getItem('fc_count_workphone')) || 0;

        // 安全解析：历史数据损坏时不能中断整个脚本启动
        let rawHistory = [];
        try {
            const _h = JSON.parse(localStorage.getItem('fc_amount_history'));
            if (Array.isArray(_h)) rawHistory = _h;
        } catch (e) {
            rawHistory = [];
            localStorage.removeItem('fc_amount_history');
        }
        let amountHistory = rawHistory.slice(-3);

        let isCalling = false;
        let panelHasAppeared = false;
        let dialStartTime = 0;
        let lastDialTime = 0;
        let isWaitingNextTask = false;
        let isProcessingWorkPhone = false;
        let isOtherBlocked = false;
        let targetButtonsList = [];
        let currentIndex = 0;
        let isListInitialized = false;
        let stepTrigger = false;
        let lastDialInfo = null;

        // 联动专用：记录刚通过系统外呼的案件，挂机后用它转工作机
        let pendingWorkItem = null;

        let lastQueryClickTime = 0;
        let lastAmountValue = null;

        // ================= 2. 创建 DOM 结构 =================
        let panel = document.createElement('div');
        panel.style.cssText = `
            position: fixed; top: ${savedTop}; left: ${savedLeft}; width: 190px;
            background: #fff; border: 1px solid #ccc; box-shadow: 0 4px 12px rgba(0,0,0,0.15);
            padding: 10px; z-index: 999999; border-radius: 6px; font-family: sans-serif; font-size: 12px;
            user-select: none;
            display: ${isMinimized ? 'none' : 'block'};
        `;

        panel.innerHTML = `
            <div id="dragHeader" style="display: flex; justify-content: space-between; align-items: center; font-weight: bold; margin-bottom: 6px; color: #333; padding-bottom: 4px; border-bottom: 1px dashed #eee; cursor: move;">
                <div style="display: flex; align-items: center;">
                    <span id="mainTitle">🤖 批量外呼</span>
                    <span id="statusDot" style="width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background-color: #ff4d4f; margin-left: 6px;"></span>
                </div>
                <div style="display: flex; align-items: center;">
                    <span id="settingsBtn" style="cursor: pointer; padding: 0 6px; font-size: 16px; color: #666; line-height: 16px;" title="设置">⚙️</span>
                    <span id="minimizeBtn" style="cursor: pointer; padding: 0 6px; font-size: 22px; line-height: 16px; color: #999; font-weight: normal;" title="最小化">-</span>
                </div>
            </div>

            <div id="amountHistoryArea" style="font-size: 11px; margin-bottom: 6px; white-space: nowrap; display: flex; justify-content: center; align-items: center; width: 100%;">
                <span id="amountHistoryText" style="color: #888; overflow: hidden; text-overflow: ellipsis;">暂无</span>
            </div>

            <div id="statsArea" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; padding: 4px 2px; background: #e6f4ff; border-radius: 4px; color: #1677ff; font-weight: bold; font-size: 10px; cursor: pointer;" title="点击清零">
                <div style="flex: 1; text-align: center; white-space: nowrap;">本人:<span id="countBenRenUI">${countBenRen}</span></div>
                <div style="flex: 1; text-align: center; white-space: nowrap;">其他:<span id="countOtherUI">${countOther}</span></div>
                <div style="flex: 1; text-align: center; white-space: nowrap;">手机:<span id="countWorkPhoneUI">${countWorkPhone}</span></div>
            </div>

            <div style="display: flex; gap: 3px; margin-bottom: 8px;">
                <button id="btnBenRen" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">本人</button>
                <button id="btnOther" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">其他</button>
                <button id="btnAll" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">本+其</button>
                <button id="btnWorkPhone" style="flex: 1; padding: 6px 0; border-radius: 4px; cursor: pointer; border: 1px solid #ddd; font-weight: bold; font-size: 11px; transition: all 0.2s;">工作机</button>
            </div>

            <div style="display: flex; gap: 4px; margin-bottom: 8px;">
                <button id="startBtn" style="flex: 1; padding: 6px 0; border: none; border-radius: 4px; cursor: pointer; color: #fff; background: #1677ff; transition: opacity 0.2s; font-size: 11px;">开始</button>
                <button id="pauseBtn" style="flex: 1; padding: 6px 0; border: none; border-radius: 4px; cursor: pointer; color: #fff; background: #ff4d4f; transition: opacity 0.2s; font-size: 11px;">暂停</button>
                <button id="btnNextStep" style="flex: 1; padding: 6px 0; border: none; border-radius: 4px; cursor: pointer; color: #fff; background: #fa8c16; transition: opacity 0.2s; font-size: 11px; display: none;">下一个</button>
            </div>

            <div id="statusLog" style="background: #f5f5f5; padding: 6px; border-radius: 4px; color: #555; height: 80px; overflow-y: auto; line-height: 1.4; font-size: 11px; cursor: default; user-select: text;">
                初始化...
            </div>

            <div id="settingsModal" style="display: none; position: fixed; top: 0; left: 0; width: 100vw; height: 100vh; background: rgba(0,0,0,0.4); z-index: 10000000; justify-content: center; align-items: center;">
                <div style="background: #fff; padding: 20px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.2); width: 250px; font-family: sans-serif;">
                    <div style="font-weight: bold; margin-bottom: 15px; color: #333; font-size: 14px; border-bottom: 1px solid #eee; padding-bottom: 8px;">设置</div>

                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                        <label style="color: #666; font-size: 13px;">默认外呼卡:</label>
                        <select id="simCardSelect" style="width: 70px; padding: 4px; border: 1px solid #ccc; border-radius: 4px; outline: none;">
                            <option value="1">卡1</option>
                            <option value="2">卡2</option>
                        </select>
                    </div>

                    <div style="display: flex; align-items: center; margin-bottom: 12px;">
                        <input type="checkbox" id="restModeCb" style="margin-right: 8px; cursor: pointer;">
                        <label for="restModeCb" style="color: #666; font-size: 13px; cursor: pointer;">休息模式</label>
                    </div>

                    <div style="display: flex; align-items: center; margin-bottom: 6px;">
                        <input type="checkbox" id="systemPhoneCb" style="margin-right: 8px; cursor: pointer;">
                        <label for="systemPhoneCb" style="color: #666; font-size: 13px; cursor: pointer;">系统+手机</label>
                    </div>
                    <div style="font-size: 11px; color: #aaa; line-height: 1.4; margin: 0 0 12px 22px;">需同时开启「工作机」。先系统外呼，挂机后自动转工作机外呼，完成后点「下一个」</div>

                    <div style="display: flex; align-items: center; margin-bottom: 14px;">
                        <input type="checkbox" id="antiSleepCb" style="margin-right: 8px; cursor: pointer;">
                        <label for="antiSleepCb" style="color: #666; font-size: 13px; cursor: pointer;">阻止系统休眠</label>
                    </div>

                    <div style="border-top: 1px dashed #eee; padding-top: 10px; margin-bottom: 12px;">
                        <button id="checkUpdateBtn" style="width: 100%; padding: 5px 0; border: 1px solid #b7eb8f; background: #f6ffed; color: #389e0d; border-radius: 4px; cursor: pointer; font-size: 12px;">检查更新（当前 v${SCRIPT_VERSION}）</button>
                    </div>

                    <div style="display: flex; justify-content: flex-end; gap: 10px;">
                        <button id="cancelSettingsBtn" style="padding: 6px 12px; border: 1px solid #ccc; background: #f5f5f5; border-radius: 4px; cursor: pointer; font-size: 13px;">取消</button>
                        <button id="saveSettingsBtn" style="padding: 6px 12px; border: none; background: #1677ff; color: #fff; border-radius: 4px; cursor: pointer; font-size: 13px;">确认</button>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(panel);

        let miniBall = document.createElement('div');
        miniBall.style.cssText = `
            position: fixed; top: ${savedTop}; left: ${savedLeft}; width: 44px; height: 44px;
            background: #1677ff; color: #fff; border-radius: 50%; box-shadow: 0 4px 12px rgba(0,0,0,0.3);
            display: ${isMinimized ? 'flex' : 'none'}; justify-content: center; align-items: center;
            font-weight: bold; font-size: 18px; cursor: pointer; z-index: 999999; user-select: none;
        `;
        miniBall.innerText = '钱';
        document.body.appendChild(miniBall);

        const btnBenRen = document.getElementById('btnBenRen');
        const btnOther = document.getElementById('btnOther');
        const btnAll = document.getElementById('btnAll');
        const btnWorkPhone = document.getElementById('btnWorkPhone');
        const startBtn = document.getElementById('startBtn');
        const pauseBtn = document.getElementById('pauseBtn');
        const btnNextStep = document.getElementById('btnNextStep');
        const statusLog = document.getElementById('statusLog');
        const minimizeBtn = document.getElementById('minimizeBtn');
        const settingsBtn = document.getElementById('settingsBtn');
        const statsArea = document.getElementById('statsArea');
        const amountHistoryText = document.getElementById('amountHistoryText');
        const statusDot = document.getElementById('statusDot');

        const settingsModal = document.getElementById('settingsModal');
        const simCardSelect = document.getElementById('simCardSelect');
        const restModeCb = document.getElementById('restModeCb');
        const systemPhoneCb = document.getElementById('systemPhoneCb');
        const antiSleepCb = document.getElementById('antiSleepCb');
        const saveSettingsBtn = document.getElementById('saveSettingsBtn');
        const cancelSettingsBtn = document.getElementById('cancelSettingsBtn');
        const checkUpdateBtn = document.getElementById('checkUpdateBtn');

        const countBenRenUI = document.getElementById('countBenRenUI');
        const countOtherUI = document.getElementById('countOtherUI');
        const countWorkPhoneUI = document.getElementById('countWorkPhoneUI');

        const dragHeader = document.getElementById('dragHeader');

        // ================= 3. 辅助与拖拽逻辑 =================
        function updateCountUI() {
            countBenRenUI.innerText = countBenRen;
            countOtherUI.innerText = countOther;
            countWorkPhoneUI.innerText = countWorkPhone;

            if (amountHistory.length > 0) {
                let htmlStr = '';
                const displayArr = amountHistory.slice(-3);
                displayArr.forEach((val, index) => {
                    if (index === displayArr.length - 1) {
                        htmlStr += `<span style="color: #ff4d4f; font-weight: bold; font-size: 12px;">${val}</span>`;
                    } else {
                        htmlStr += `<span style="color: #888;">${val}</span>`;
                    }
                    if (index < displayArr.length - 1) {
                        htmlStr += `<span style="color: #ccc; margin: 0 3px; font-size: 10px;">→</span>`;
                    }
                });
                amountHistoryText.innerHTML = htmlStr;
            } else {
                amountHistoryText.innerText = '暂无';
            }
        }

        let currentDotColor = '';
        function updateDotStatus() {
            if (!statusDot) return;
            let lastQueryTime = parseInt(localStorage.getItem('fc_last_query_time')) || 0;
            let isRecent = (Date.now() - lastQueryTime) <= 20000;

            let targetColor = isRecent ? 'green' : 'red';
            if (currentDotColor !== targetColor) {
                currentDotColor = targetColor;
                statusDot.className = isRecent ? 'dot-green' : 'dot-red';
            }
        }

        // 空格键消除全屏遮罩（跨页同步清除）
        document.addEventListener('keydown', (e) => {
            if (e.code === 'Space' && overlay.style.display === 'block') {
                overlay.style.display = 'none';
                localStorage.setItem('fc_rest_alert_active', 'false');
            }
        });

        // 设置弹窗交互
        settingsBtn.addEventListener('click', () => {
            simCardSelect.value = simCardPreference;
            restModeCb.checked = isRestMode;
            systemPhoneCb.checked = isSystemPhoneMode;
            antiSleepCb.checked = isAntiSleepMode;
            settingsModal.style.display = 'flex';
        });

        cancelSettingsBtn.addEventListener('click', () => {
            settingsModal.style.display = 'none';
        });

        saveSettingsBtn.addEventListener('click', () => {
            simCardPreference = simCardSelect.value;
            isRestMode = restModeCb.checked;
            isSystemPhoneMode = systemPhoneCb.checked;
            isAntiSleepMode = antiSleepCb.checked;

            localStorage.setItem('fc_sim_card_preference', simCardPreference);
            localStorage.setItem('fc_rest_mode', isRestMode);
            localStorage.setItem('fc_system_phone_mode', isSystemPhoneMode);
            localStorage.setItem('fc_anti_sleep', isAntiSleepMode);

            settingsModal.style.display = 'none';
            log(`✅ 设置已保存`, 'green');

            if (isSystemPhoneMode) {
                if (isWorkPhoneMode) {
                    log(`🔗 系统+手机 已开启，联动生效`, '#52c41a');
                } else {
                    log(`ℹ️ 系统+手机 已开启，但未开「工作机」，暂不联动`, 'orange');
                }
            }
            // 通话或手机拨打过程中不能清空联动标记，否则挂机后不会转工作机
            if (!isCalling && !isProcessingWorkPhone) {
                pendingWorkItem = null;
            }

            if (isAntiSleepMode) {
                preventSystemSleep();
            }
        });

        // 检查更新
        checkUpdateBtn.addEventListener('click', async () => {
            checkUpdateBtn.disabled = true;
            const old = checkUpdateBtn.textContent;
            checkUpdateBtn.textContent = '检查中...';
            try {
                await checkUpdate(false);
            } finally {
                checkUpdateBtn.disabled = false;
                checkUpdateBtn.textContent = old;
            }
        });

        statsArea.addEventListener('click', () => {
            if (confirm('要将拨打次数和金额记录清零吗？')) {
                countBenRen = 0; countOther = 0; countWorkPhone = 0;
                amountHistory = [];
                localStorage.setItem('fc_count_benren', '0');
                localStorage.setItem('fc_count_other', '0');
                localStorage.setItem('fc_count_workphone', '0');
                localStorage.setItem('fc_amount_history', '[]');
                updateCountUI();
            }
        });

        minimizeBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            panel.style.display = 'none';
            miniBall.style.display = 'flex';
            localStorage.setItem('fc_panel_minimized', 'true');
        });

        let ballDragStartX, ballDragStartY, ballInitialLeft, ballInitialTop;
        let isBallDragging = false, ballMoved = false;

        miniBall.addEventListener('mousedown', function (e) {
            isBallDragging = true; ballMoved = false;
            ballDragStartX = e.clientX; ballDragStartY = e.clientY;
            const rect = miniBall.getBoundingClientRect();
            ballInitialLeft = rect.left; ballInitialTop = rect.top;
            miniBall.style.left = ballInitialLeft + 'px'; miniBall.style.top = ballInitialTop + 'px';
            e.preventDefault();
        });

        document.addEventListener('mousemove', function (e) {
            if (!isBallDragging) return;
            const dx = e.clientX - ballDragStartX;
            const dy = e.clientY - ballDragStartY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) ballMoved = true;
            if (ballMoved) {
                let newLeft = ballInitialLeft + dx;
                let newTop = ballInitialTop + dy;
                const maxX = window.innerWidth - miniBall.offsetWidth;
                const maxY = window.innerHeight - miniBall.offsetHeight;
                if (newLeft < 0) newLeft = 0; if (newTop < 0) newTop = 0;
                if (newLeft > maxX) newLeft = maxX; if (newTop > maxY) newTop = maxY;
                miniBall.style.left = newLeft + 'px'; miniBall.style.top = newTop + 'px';
                panel.style.left = newLeft + 'px'; panel.style.top = newTop + 'px';
            }
        });

        document.addEventListener('mouseup', function () {
            if (isBallDragging) {
                isBallDragging = false;
                if (ballMoved) {
                    localStorage.setItem('fc_panel_left', miniBall.style.left);
                    localStorage.setItem('fc_panel_top', miniBall.style.top);
                } else {
                    miniBall.style.display = 'none';
                    panel.style.display = 'block';
                    localStorage.setItem('fc_panel_minimized', 'false');
                }
            }
        });

        let isDragging = false, dragStartX, dragStartY, initialLeft, initialTop;
        dragHeader.addEventListener('mousedown', function (e) {
            if (e.target.id === 'minimizeBtn' || e.target.id === 'settingsBtn' || e.target.id === 'statusDot') return;
            isDragging = true;
            dragStartX = e.clientX; dragStartY = e.clientY;
            const rect = panel.getBoundingClientRect();
            initialLeft = rect.left; initialTop = rect.top;
            panel.style.left = initialLeft + 'px'; panel.style.top = initialTop + 'px';
            e.preventDefault();
        });

        document.addEventListener('mousemove', function (e) {
            if (!isDragging) return;
            e.preventDefault();
            const dx = e.clientX - dragStartX;
            const dy = e.clientY - dragStartY;
            let newLeft = initialLeft + dx, newTop = initialTop + dy;
            const maxX = window.innerWidth - panel.offsetWidth;
            const maxY = window.innerHeight - panel.offsetHeight;
            if (newLeft < 0) newLeft = 0; if (newTop < 0) newTop = 0;
            if (newLeft > maxX) newLeft = maxX; if (newTop > maxY) newTop = maxY;
            panel.style.left = newLeft + 'px'; panel.style.top = newTop + 'px';
            miniBall.style.left = newLeft + 'px'; miniBall.style.top = newTop + 'px';
        });

        document.addEventListener('mouseup', function () {
            if (isDragging) {
                isDragging = false;
                localStorage.setItem('fc_panel_left', panel.style.left);
                localStorage.setItem('fc_panel_top', panel.style.top);
            }
        });

        // ================= 4. 业务逻辑 =================
        // 联动是否实际生效：设置里开了「系统+手机」且主界面开了「工作机」
        function canLink() {
            return isSystemPhoneMode && isWorkPhoneMode;
        }

        function updateRelationUI() {
            const setStyle = (btn, active) => {
                btn.style.background = active ? '#1677ff' : '#f5f5f5';
                btn.style.color = active ? '#fff' : '#333';
                btn.style.borderColor = active ? '#1677ff' : '#ddd';
            };
            setStyle(btnBenRen, targetRelation === '本人');
            setStyle(btnOther, targetRelation === '其他');
            setStyle(btnAll, targetRelation === '本+其');

            btnWorkPhone.style.background = isWorkPhoneMode ? '#52c41a' : '#f5f5f5';
            btnWorkPhone.style.color = isWorkPhoneMode ? '#fff' : '#333';
            btnWorkPhone.style.borderColor = isWorkPhoneMode ? '#52c41a' : '#ddd';

            if (isWorkPhoneMode) {
                btnNextStep.style.display = 'block';
            } else {
                btnNextStep.style.display = 'none';
                stepTrigger = false;
            }
        }

        function updateButtonUI() {
            if (isRunning) {
                startBtn.disabled = true; startBtn.style.opacity = '0.5'; startBtn.style.cursor = 'not-allowed';
                pauseBtn.disabled = false; pauseBtn.style.opacity = '1'; pauseBtn.style.cursor = 'pointer';
                miniBall.style.background = '#52c41a';
            } else {
                startBtn.disabled = false; startBtn.style.opacity = '1'; startBtn.style.cursor = 'pointer';
                pauseBtn.disabled = true; pauseBtn.style.opacity = '0.5'; pauseBtn.style.cursor = 'not-allowed';
                miniBall.style.background = '#1677ff';
            }
        }

        function log(text, color = '#555') {
            console.log(`【外呼控制台】${text}`);
            statusLog.innerHTML += `<div style="color: ${color}; margin-bottom: 2px;">${text}</div>`;
            if (statusLog.children.length > 30) statusLog.removeChild(statusLog.firstElementChild);
            statusLog.scrollTop = statusLog.scrollHeight;
        }

        function simulateRealClick(element) {
            if (!element) return;
            try {
                const rect = element.getBoundingClientRect();
                const x = rect.left + rect.width / 2;
                const y = rect.top + rect.height / 2;

                const opts = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y };

                element.dispatchEvent(new MouseEvent('mousedown', opts));
                element.dispatchEvent(new MouseEvent('mouseup', opts));
                element.dispatchEvent(new MouseEvent('click', opts));
            } catch (e) { }
        }

        function isElementClickable(btn) {
            if (!btn) return false;
            if (btn.disabled) return false;
            const className = btn.className || '';
            if (className.includes('disabled') || className.includes('mtd-btn-disabled')) return false;
            const style = window.getComputedStyle(btn);
            if (style.pointerEvents === 'none') return false;
            if (parseFloat(style.opacity) < 0.5) return false;
            return true;
        }

        function checkVisibleCallingPanel() {
            if (document.body.innerText.includes('置忙')) return false;

            // 只扫描可能承载按钮文案的节点，避免每 500ms 遍历全页元素导致卡顿
            const elements = document.querySelectorAll('button, [role="button"], a, span, div');
            for (let el of elements) {
                if (el.children.length === 0) {
                    const text = el.textContent.trim();
                    if (text === '挂断' || text === '振铃中') {
                        const rect = el.getBoundingClientRect();
                        if (rect.width > 0 && rect.height > 0) {
                            return true;
                        }
                    }
                }
            }
            return false;
        }

        // 识别并跳过云手机按钮
        function hoverWorkPhoneIcon(targetRow) {
            let icons = targetRow.querySelectorAll('i.mtdicon-phone');
            if (icons.length === 0) {
                icons = document.querySelectorAll('i.mtdicon-phone');
            }

            for (let i = icons.length - 1; i >= 0; i--) {
                const icon = icons[i];
                const rect = icon.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                    const el = icon.parentElement || icon;

                    // 识别并跳过云手机按钮
                    let isCloud = false;
                    let checkNodes = [icon, el, el.parentElement];
                    for (let node of checkNodes) {
                        if (!node) continue;
                        if ((node.innerText || '').includes('云') ||
                            (node.getAttribute && (node.getAttribute('title') || '').includes('云')) ||
                            (node.innerHTML || '').includes('云')) {
                            isCloud = true;
                            break;
                        }
                        const cls = (node.className && node.className.toString()) || '';
                        if (cls.includes('cloud') || cls.includes('yun')) {
                            isCloud = true;
                            break;
                        }
                    }

                    if (isCloud) {
                        continue;
                    }

                    const events = ['mouseover', 'mouseenter', 'mousemove', 'pointerover', 'pointerenter'];
                    events.forEach(evType => {
                        const event = evType.startsWith('pointer') ?
                            new PointerEvent(evType, { bubbles: true, cancelable: true, view: window }) :
                            new MouseEvent(evType, { bubbles: true, cancelable: true, view: window });
                        el.dispatchEvent(event);
                    });
                    return true;
                }
            }
            return false;
        }

        function waitAndClickCard1(attempt = 1) {
            if (attempt > 15) {
                log(`⚠️ 等了7.5秒未找到任何卡，脚本暂停`, 'red');
                isProcessingWorkPhone = false;
                isRunning = false;
                updateButtonUI();
                return;
            }

            let targetCard = null;
            let fallbackCard = null;

            const simTexts = document.querySelectorAll('.sim-card-text');
            for (let el of simTexts) {
                if (el.getBoundingClientRect().width === 0) continue;

                let container = el;
                for (let i = 0; i < 3; i++) {
                    if (!container) break;
                    const style = window.getComputedStyle(container);
                    if (style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent') {
                        break;
                    }
                    container = container.parentElement;
                }
                if (!container) container = el.parentElement || el;

                if (!fallbackCard) fallbackCard = container;

                const txt = container.innerText || '';
                const innerHTML = container.innerHTML;

                if (simCardPreference === '1') {
                    if (txt.match(/^1\s*[\d*]{11}/) || txt.includes('卡1') || innerHTML.includes('>1<')) {
                        targetCard = container;
                        break;
                    }
                } else if (simCardPreference === '2') {
                    if (txt.match(/^2\s*[\d*]{11}/) || txt.includes('卡2') || innerHTML.includes('>2<')) {
                        targetCard = container;
                        break;
                    }
                }
            }

            if (!targetCard && fallbackCard) {
                targetCard = fallbackCard;
            }

            if (targetCard) {
                let finalCardNum = '';
                const targetTxt = targetCard.innerText || '';
                const targetHtml = targetCard.innerHTML;

                if (targetTxt.match(/^1\s*[\d*]{11}/) || targetTxt.includes('卡1') || targetHtml.includes('>1<')) {
                    finalCardNum = '1';
                } else if (targetTxt.match(/^2\s*[\d*]{11}/) || targetTxt.includes('卡2') || targetHtml.includes('>2<')) {
                    finalCardNum = '2';
                } else {
                    const spans = targetCard.querySelectorAll('span');
                    for (let sp of spans) {
                        let v = sp.innerText.trim();
                        if (v === '1' || v === '2') { finalCardNum = v; break; }
                    }
                }
                if (!finalCardNum) finalCardNum = simCardPreference;

                log(`📞 找到卡${finalCardNum}，点击拨打！`, 'green');
                simulateRealClick(targetCard);

                const item = targetButtonsList[currentIndex - 1];
                if (item) {
                    lastDialInfo = { type: item.type, mode: 'work' };
                }

                countWorkPhone++;
                localStorage.setItem('fc_count_workphone', countWorkPhone);
                updateCountUI();

                log(`✅ 手机已拨出请手动操作，完成后点「下一个」`, 'orange');
                isProcessingWorkPhone = false;
                isRunning = false;
                updateButtonUI();
            } else {
                setTimeout(() => waitAndClickCard1(attempt + 1), 500);
            }
        }

        // 触发工作机外呼（联动第二阶段与纯工作机模式共用）
        function dialByWorkPhone(item) {
            isProcessingWorkPhone = true;
            log(`🎯 通过手机拨打 (${item.type})...`, 'green');

            if (item.row) simulateRealClick(item.row);

            setTimeout(() => {
                let success = hoverWorkPhoneIcon(item.row);
                if (success) {
                    setTimeout(() => {
                        waitAndClickCard1();
                    }, 1000);
                } else {
                    log(`⚠️ 未找到工作机图标，该号码手机外呼已跳过；可点「下一个」继续`, 'red');
                    isProcessingWorkPhone = false;
                    isRunning = false; updateButtonUI();
                }
            }, 500);
        }

        function scanTargetButtons() {
            targetButtonsList = [];
            const rows = document.querySelectorAll('tr, .mtd-table-row');

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                let rowText = row.innerText || '';
                row.querySelectorAll('input, select').forEach(input => {
                    if (input.value) rowText += ' ' + input.value;
                });

                let type = '其他';
                if (rowText.includes('本人')) type = '本人';

                let match = false;
                if (targetRelation === '本人' && type === '本人') match = true;
                else if (targetRelation === '其他' && type !== '本人') match = true;
                else if (targetRelation === '本+其') match = true;

                if (match) {
                    const callBtn = row.querySelector('button.case-detail-contact-system-call');
                    if (callBtn && isElementClickable(callBtn)) {
                        if (!targetButtonsList.some(item => item.btn === callBtn)) {
                            targetButtonsList.push({ btn: callBtn, type: type, row: row });
                        }
                    }
                }
            }

            // 选择"本+其"模式时强制排序，让"本人"优先于"其他"
            if (targetRelation === '本+其') {
                targetButtonsList.sort((a, b) => {
                    if (a.type === '本人' && b.type !== '本人') return -1;
                    if (a.type !== '本人' && b.type === '本人') return 1;
                    return 0;
                });
            }

            currentIndex = 0;
            pendingWorkItem = null;
            isListInitialized = true;

            if (targetButtonsList.length > 0) {
                log(`📋 盘点: ${targetButtonsList.length} 个可拨号码`, 'green');
                if (isWorkPhoneMode && isRunning && currentIndex === 0 && !canLink()) {
                    stepTrigger = true;
                }
            } else {
                log(`📋 本页无【${targetRelation}】可拨号码`, 'orange');
                log(`⏩ 自动切下一任务`, 'blue');
                isWaitingNextTask = true;
                setTimeout(clickNextTask, 1500);
            }
        }

        function clickNextTask() {
            const allElements = document.querySelectorAll('*');
            let found = false;

            for (let el of allElements) {
                if (el.children.length === 0 && el.textContent.trim() === '下一任务') {
                    log("🔍 寻找并点击下一任务", 'green');
                    simulateRealClick(el);
                    found = true;

                    isWaitingNextTask = true;
                    isListInitialized = false;
                    targetButtonsList = [];
                    currentIndex = 0;
                    isCalling = false;
                    panelHasAppeared = false;
                    stepTrigger = false;
                    isOtherBlocked = false;
                    lastDialInfo = null;
                    pendingWorkItem = null;

                    setTimeout(() => { isWaitingNextTask = false; }, 3000);
                    return;
                }
            }
            if (!found) log("⚠️ 未找到“下一任务”", 'orange');
        }

        const switchMode = (mode) => {
            if (targetRelation === mode) return;
            targetRelation = mode;
            localStorage.setItem('fc_auto_dial_target', targetRelation);
            updateRelationUI();
            isListInitialized = false;
            isOtherBlocked = false;
            pendingWorkItem = null;
            log(`切换目标：【${targetRelation}】`, 'blue');
        };

        btnBenRen.addEventListener('click', () => switchMode('本人'));
        btnOther.addEventListener('click', () => switchMode('其他'));
        btnAll.addEventListener('click', () => switchMode('本+其'));

        btnWorkPhone.addEventListener('click', () => {
            isWorkPhoneMode = !isWorkPhoneMode;
            localStorage.setItem('fc_is_workphone', isWorkPhoneMode);
            updateRelationUI();
            log(`工作机模式：${isWorkPhoneMode ? '开启' : '关闭'}`, isWorkPhoneMode ? '#52c41a' : '#555');
            isListInitialized = false;
            pendingWorkItem = null;

            if (isSystemPhoneMode) {
                if (isWorkPhoneMode) log(`🔗 系统+手机联动生效`, '#52c41a');
                else log(`ℹ️ 已关闭工作机，联动暂停`, 'orange');
            }
        });

        btnNextStep.addEventListener('click', () => {
            if (!isWorkPhoneMode) return;
            if (isProcessingWorkPhone) return;

            if (!isListInitialized) {
                log("⏳ 正在盘点，请稍后...", 'orange');
                return;
            }

            let hasRemaining = false;
            for (let i = currentIndex; i < targetButtonsList.length; i++) {
                if (isOtherBlocked && targetButtonsList[i].type !== '本人') continue;
                hasRemaining = true;
                break;
            }

            if (!hasRemaining) {
                log(`✅ 号码已打完，自动切换`, 'orange');
                isWaitingNextTask = true;
                setTimeout(clickNextTask, 1000);
                return;
            }

            pendingWorkItem = null;
            isRunning = true;
            stepTrigger = true;
            updateButtonUI();
            log(`👉 触发下一个案件...`, 'blue');
        });

        startBtn.addEventListener('click', () => {
            isRunning = true;
            localStorage.setItem('fc_auto_dial_running', 'true');
            updateButtonUI();
            statusLog.innerHTML = '';
            isListInitialized = false;
            isCalling = false;
            panelHasAppeared = false;
            isProcessingWorkPhone = false;
            isOtherBlocked = false;
            lastDialInfo = null;
            pendingWorkItem = null;

            // 联动模式无需单步触发；纯工作机模式仍用 stepTrigger
            stepTrigger = (isWorkPhoneMode && !isSystemPhoneMode) ? true : false;

            log(`✅ 运行目标：${targetRelation} | 工作机：${isWorkPhoneMode ? '是' : '否'} | 系统+手机：${isSystemPhoneMode ? '是' : '否'}`, 'green');
            if (canLink()) {
                log(`🔗 联动已生效：先系统外呼 → 挂机后自动转工作机 → 完成后点「下一个」`, '#52c41a');
            }
        });

        pauseBtn.addEventListener('click', () => {
            isRunning = false;
            localStorage.setItem('fc_auto_dial_running', 'false');
            updateButtonUI();
            pendingWorkItem = null;
            log("🛑 已暂停。", 'red');
        });

        updateButtonUI();
        updateRelationUI();
        updateCountUI();
        if (isRunning) log(`🔄 运行目标：${targetRelation}`, 'green');
        else log("等待运行...");

        // ================= 5. 多线程后台定时器 (Web Worker) =================
        window.addEventListener('storage', (e) => {
            if (e.key === 'fc_amount_history') {
                let raw = [];
                try {
                    raw = JSON.parse(e.newValue) || [];
                } catch (err) {
                    raw = [];
                }
                if (!Array.isArray(raw)) raw = [];
                amountHistory = raw.slice(-3);
                updateCountUI();
            }
            if (e.key === 'fc_last_query_time') {
                updateDotStatus();
            }
            // 跨页面同步休息模式告警状态
            if (e.key === 'fc_rest_alert_active') {
                if (e.newValue === 'true') {
                    overlay.style.display = 'block';
                } else {
                    overlay.style.display = 'none';
                }
            }
        });

        // 初始化时检查一次告警状态
        if (localStorage.getItem('fc_rest_alert_active') === 'true') {
            overlay.style.display = 'block';
        }

        setInterval(updateDotStatus, 1000);

        let wakeLock = null;
        async function preventSystemSleep() {
            if (!isAntiSleepMode) return;
            try {
                if ('wakeLock' in navigator) {
                    wakeLock = await navigator.wakeLock.request('screen');
                }
            } catch (err) { }
        }

        setInterval(() => {
            if (!isAntiSleepMode) return;
            if ('wakeLock' in navigator && !wakeLock) preventSystemSleep();
            try {
                const evt = new MouseEvent('mousemove', { clientX: Math.random() * 10, clientY: Math.random() * 10, bubbles: true });
                document.dispatchEvent(evt);
            } catch (e) { }
        }, 60000);

        document.addEventListener('visibilitychange', async () => {
            if (document.visibilityState === 'visible' && isAntiSleepMode) preventSystemSleep();
        });

        const workerCode = `
            setInterval(() => {
                postMessage('tick');
            }, 2000);
        `;
        const blob = new Blob([workerCode], { type: 'application/javascript' });
        const worker = new Worker(URL.createObjectURL(blob));

        worker.onmessage = () => {
            if (!window.location.href.includes('/expenses/collect/manage/settle')) return;

            let amountInput = null;
            const inputs = document.querySelectorAll('input');
            for (let el of inputs) {
                if (el.offsetWidth === 0 || el.offsetHeight === 0) continue;
                let parent = el.parentElement;
                for (let i = 0; i < 3; i++) {
                    if (!parent) break;
                    const pText = parent.innerText || parent.textContent || '';
                    if (pText.includes('还款金额') || pText.includes('款金额')) {
                        amountInput = el;
                        break;
                    }
                    parent = parent.parentElement;
                }
                if (amountInput) break;
            }
            if (!amountInput) {
                for (let el of inputs) {
                    if (el.offsetWidth === 0 || el.offsetHeight === 0) continue;
                    let val = el.value.trim();
                    if (val.match(/^\d+(\.\d{1,2})?$/) && parseFloat(val) >= 0) {
                        let parent = el.parentElement;
                        if (parent && (parent.innerText.includes('金额') || el.className.includes('amount'))) {
                            amountInput = el;
                            break;
                        }
                    }
                }
            }

            if (amountInput) {
                let currentVal = amountInput.value.trim();
                if (currentVal !== lastAmountValue) {
                    if (currentVal !== '') {
                        if (amountHistory[amountHistory.length - 1] !== currentVal) {
                            amountHistory.push(currentVal);
                            amountHistory = amountHistory.slice(-3);
                            localStorage.setItem('fc_amount_history', JSON.stringify(amountHistory));
                            updateCountUI();

                            // 休息模式：金额变动时，触发跨页面告警
                            if (isRestMode) {
                                localStorage.setItem('fc_rest_alert_active', 'true');
                            }
                        }
                    }
                    lastAmountValue = currentVal;
                }
            }

            if (Date.now() - lastQueryClickTime > 10000) {
                lastQueryClickTime = Date.now();

                let hasYuqi = false;
                let hasBufen = false;
                document.querySelectorAll('.ant-select-selection-item').forEach(item => {
                    let text = item.innerText.trim();
                    if (text.includes('逾期还清')) hasYuqi = true;
                    if (text.includes('部分还款')) hasBufen = true;
                });

                if (!hasYuqi || !hasBufen) {
                    let selectBox = document.querySelector('.ant-select-selector');
                    if (selectBox) {
                        simulateRealClick(selectBox);
                        setTimeout(() => {
                            let options = document.querySelectorAll('.ant-select-item-option-content');
                            for (let opt of options) {
                                let text = opt.innerText.trim();
                                if ((text === '逾期还清' && !hasYuqi) || (text === '部分还款' && !hasBufen)) {
                                    simulateRealClick(opt);
                                    break;
                                }
                            }
                            document.body.click();
                        }, 500);
                    }
                }

                let queryBtn = null;
                const allBtns = document.querySelectorAll('button, a, .ant-btn');
                for (let btn of allBtns) {
                    if (btn.offsetWidth === 0 || btn.offsetHeight === 0) continue;
                    if (btn.innerText && btn.innerText.replace(/\s/g, '') === '查询') {
                        queryBtn = btn;
                        break;
                    }
                    if (btn.textContent && btn.textContent.replace(/\s/g, '') === '查询') {
                        queryBtn = btn;
                        break;
                    }
                }

                if (queryBtn) {
                    simulateRealClick(queryBtn);
                    localStorage.setItem('fc_last_query_time', Date.now());
                    updateDotStatus();
                }
            }
        };

        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                lastQueryClickTime = 0;
                updateDotStatus();
            }
        });

        // ================= 6. 核心引擎 (外呼部分) =================
        setInterval(() => {
            const bodyText = document.body.innerText || document.body.textContent || '';

            const isBlocked = bodyText.includes('本人未失联') ||
                bodyText.includes('优先拨打本人电话') ||
                bodyText.includes('超过优先级频次限制') ||
                bodyText.includes('超过频次限制');

            if (isBlocked) {
                if (!isWaitingNextTask) {
                    if (lastDialInfo) {
                        if (lastDialInfo.mode === 'work') {
                            countWorkPhone = Math.max(0, countWorkPhone - 1);
                            localStorage.setItem('fc_count_workphone', countWorkPhone);
                        } else if (lastDialInfo.mode === 'normal') {
                            if (lastDialInfo.type === '本人') {
                                countBenRen = Math.max(0, countBenRen - 1);
                                localStorage.setItem('fc_count_benren', countBenRen);
                            } else {
                                countOther = Math.max(0, countOther - 1);
                                localStorage.setItem('fc_count_other', countOther);
                            }
                        }
                        updateCountUI();
                        lastDialInfo = null;
                    }

                    log(`⛔ 系统拦截，自动切换`, 'red');
                    isRunning = false;
                    isCalling = false;
                    isProcessingWorkPhone = false;
                    isWaitingNextTask = true;
                    pendingWorkItem = null;
                    clickNextTask();
                }
                return;
            }

            if (isProcessingWorkPhone) return;

            if (bodyText.includes('当前队列已完成') || bodyText.includes('工作队列已完成')) {
                if (isRunning) {
                    isRunning = false;
                    localStorage.setItem('fc_auto_dial_running', 'false');
                    updateButtonUI();
                    log("🛑 当前工作已完成，脚本停止。", 'red');
                }
                return;
            }

            if (!isRunning || isWaitingNextTask) return;

            const hasPanel = checkVisibleCallingPanel();

            if (!isListInitialized) {
                const allCallBtns = document.querySelectorAll('button.case-detail-contact-system-call');
                if (allCallBtns.length > 0) scanTargetButtons();
                return;
            }

            if (isCalling) {
                if (hasPanel) {
                    if (!panelHasAppeared) {
                        panelHasAppeared = true;
                        lastDialInfo = null;
                        log("📞 通话中...", 'blue');
                    }
                } else {
                    if (panelHasAppeared) {
                        log("📴 已挂机", 'blue');
                        isCalling = false;
                        panelHasAppeared = false;
                        lastDialTime = Date.now();

                        // 联动：系统外呼挂机后，自动转工作机外呼同一案件
                        if (canLink() && pendingWorkItem) {
                            const it = pendingWorkItem;
                            pendingWorkItem = null;
                            log(`📱 系统外呼结束，自动转工作机外呼（${it.type}）`, '#722ed1');
                            dialByWorkPhone(it);
                        }
                    } else {
                        if (Date.now() - dialStartTime > 3000) {
                            log("⚠️ 3秒无通话响应，跳过", 'orange');
                            isCalling = false;
                            lastDialTime = Date.now();

                            // 联动：系统外呼无响应时也转工作机，保证案件不被漏掉
                            if (canLink() && pendingWorkItem) {
                                const it = pendingWorkItem;
                                pendingWorkItem = null;
                                log(`📱 系统外呼无响应，直接转工作机外呼（${it.type}）`, '#722ed1');
                                dialByWorkPhone(it);
                            }
                        }
                    }
                }
                return;
            }

            if (!isCalling) {
                if (Date.now() - lastDialTime < 1000) return;

                if (currentIndex >= targetButtonsList.length) {
                    if (isWorkPhoneMode) {
                        return;
                    } else {
                        log(`✅ 已打完，切下一任务`, 'orange');
                        isWaitingNextTask = true;
                        setTimeout(clickNextTask, 1000);
                    }
                    return;
                }

                const item = targetButtonsList[currentIndex];
                if (item) {
                    if (isOtherBlocked && item.type !== '本人') {
                        log(`⏩ 跳过被拦截的号码`, '#888');
                        currentIndex++;
                        return;
                    }

                    const nextBtn = item.btn;
                    if (!document.body.contains(nextBtn)) {
                        currentIndex++;
                        return;
                    }

                    // ---------- 联动模式：第一阶段走系统外呼 ----------
                    if (canLink()) {
                        if (!isElementClickable(nextBtn)) {
                            currentIndex++;
                            return;
                        }
                        log(`🎯 联动-系统外呼 第 ${currentIndex + 1}/${targetButtonsList.length} 个 (${item.type})`, 'green');
                        simulateRealClick(nextBtn);

                        lastDialInfo = { type: item.type, mode: 'normal' };

                        if (item.type === '本人') {
                            countBenRen++;
                            localStorage.setItem('fc_count_benren', countBenRen);
                        } else {
                            countOther++;
                            localStorage.setItem('fc_count_other', countOther);
                        }
                        updateCountUI();

                        pendingWorkItem = item;
                        isCalling = true;
                        panelHasAppeared = false;
                        dialStartTime = Date.now();
                        currentIndex++;
                        return;
                    }

                    // ---------- 纯工作机模式 ----------
                    if (isWorkPhoneMode) {
                        if (!stepTrigger) return;

                        currentIndex++;
                        stepTrigger = false;
                        dialByWorkPhone(item);
                        return;
                    }

                    // ---------- 纯系统外呼模式 ----------
                    if (!isElementClickable(nextBtn)) {
                        currentIndex++;
                        return;
                    }

                    log(`🎯 拨打第 ${currentIndex + 1}/${targetButtonsList.length} 个 (${item.type})`, 'green');
                    simulateRealClick(nextBtn);

                    lastDialInfo = { type: item.type, mode: 'normal' };

                    if (item.type === '本人') {
                        countBenRen++;
                        localStorage.setItem('fc_count_benren', countBenRen);
                    } else {
                        countOther++;
                        localStorage.setItem('fc_count_other', countOther);
                    }
                    updateCountUI();

                    isCalling = true;
                    panelHasAppeared = false;
                    dialStartTime = Date.now();
                    currentIndex++;
                }
            }

        }, 500);
    })();
})();
