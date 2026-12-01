// Mobile Steering Wheel Controller Logic
// 手機端控制器：P/D/R 檔位、明確點擊切換煞車 (無長按誤判)、540度體感陀螺儀、全螢幕適配

document.addEventListener('DOMContentLoaded', () => {
    // DOM 元素
    const virtualWheel = document.getElementById('virtual-wheel');
    const turnsBadge = document.getElementById('turns-badge');
    const connDot = document.getElementById('conn-dot');
    const connText = document.getElementById('conn-text');
    const gearIndicatorPill = document.getElementById('gear-indicator-pill');

    const btnGearP = document.getElementById('btn-gear-p');
    const btnGearD = document.getElementById('btn-gear-d');
    const btnGearR = document.getElementById('btn-gear-r');
    const brakePedal = document.getElementById('brake-pedal');
    const pedalIcon = brakePedal.querySelector('.pedal-icon');
    const pedalTitle = brakePedal.querySelector('.pedal-title');
    const pedalSubText = document.getElementById('pedal-sub-text');

    const btnCalibrate = document.getElementById('btn-calibrate');
    const btnReset = document.getElementById('btn-reset');
    const btnEnableGyro = document.getElementById('btn-enable-gyro');

    // 控制器狀態
    let currentAngle = 0; // -540 ~ +540 度 (負值向左，正值向右)
    const maxAngle = 540;
    let lastRawAngle = null;
    let gyroEnabled = false;

    let wheelPointerId = null;
    let touchStartAngle = 0;
    let wheelAngleOnTouchStart = 0;

    let currentGear = 'P'; // 預設 P 檔停車
    let isBrakeHeld = true; // 預設煞停鎖定
    let lastBrakeTapTime = 0;

    // 從網址讀取房間代號 (例如 ?room=scurve-1234)
    const urlParams = new URLSearchParams(window.location.search);
    const roomId = urlParams.get('room');

    let peerClient = null;

    if (roomId) {
        connText.textContent = `連線中 (${roomId})...`;
        peerClient = new PhonePeerConnection(
            roomId,
            (data) => {
                if (data.type === 'telemetry') {
                    if (data.isPressed && navigator.vibrate) {
                        navigator.vibrate(120); // 壓線手機震動反饋
                    }
                    // 示範模式運行中，同步電腦端檔位與煞車顯示
                    if (data.gear && (data.gear !== currentGear || (typeof data.isBraking === 'boolean' && data.isBraking !== isBrakeHeld))) {
                        applyRemoteState(data.gear, typeof data.isBraking === 'boolean' ? data.isBraking : isBrakeHeld);
                    }
                } else if (data.type === 'sync_state') {
                    applyRemoteState(data.gear || currentGear, typeof data.isBraking === 'boolean' ? data.isBraking : isBrakeHeld);
                } else if (data.type === 'status_reset') {
                    lastRawAngle = null;
                    updateWheelUI(0, false);
                    applyRemoteState('P', true);
                }
            },
            (status) => {
                if (status === 'connected') {
                    connText.textContent = '已連線電腦';
                    connDot.className = 'conn-dot connected';
                    syncAllStateToHost();
                } else if (status === 'disconnected') {
                    connText.textContent = '連線中斷';
                    connDot.className = 'conn-dot';
                } else if (status === 'error') {
                    connText.textContent = '連線異常';
                    connDot.className = 'conn-dot error';
                }
            }
        );
    } else {
        connText.textContent = '未指定房間 (請掃描電腦端 QR Code)';
    }

    function syncAllStateToHost() {
        if (!peerClient) return;
        peerClient.send({
            type: 'control_state',
            gear: currentGear,
            braking: currentGear === 'P' ? true : isBrakeHeld,
            angle: currentAngle
        });
    }

    function sendSteering(angle) {
        if (peerClient) {
            peerClient.send({
                type: 'steering',
                angle: angle
            });
        }
    }

    // 更新方向盤角度與 UI
    function updateWheelUI(angle, notifyHost = true) {
        currentAngle = Math.max(-maxAngle, Math.min(maxAngle, angle));
        virtualWheel.style.transform = `rotate(${currentAngle}deg)`;

        const turns = (currentAngle / 360).toFixed(1);
        if (Math.abs(currentAngle) < 15) {
            turnsBadge.textContent = '已回正 (0.0 圈)';
            turnsBadge.className = 'turns-badge straight';
        } else {
            const dir = currentAngle > 0 ? '右' : '左';
            const isLock = Math.abs(currentAngle) >= 530;
            turnsBadge.textContent = `向${dir} ${Math.abs(turns)} 圈${isLock ? ' (打到底)' : ''}`;
            turnsBadge.className = isLock ? 'turns-badge locked' : 'turns-badge';
        }

        if (notifyHost) {
            sendSteering(currentAngle);
        }
    }

    function renderGearAndBrakeUI() {
        [btnGearP, btnGearD, btnGearR].forEach(btn => btn.classList.remove('active'));

        if (currentGear === 'P') {
            btnGearP.classList.add('active');
            gearIndicatorPill.textContent = 'P 檔 (停車)';
            gearIndicatorPill.className = 'gear-indicator-pill P';

            brakePedal.classList.remove('released');
            brakePedal.classList.add('auto-held');
            pedalIcon.textContent = '🅿️';
            pedalTitle.textContent = 'P 檔停車中';
            pedalSubText.textContent = '先切 D/R 檔再點煞車出發';
            return;
        }

        if (currentGear === 'D') {
            btnGearD.classList.add('active');
            gearIndicatorPill.textContent = 'D 檔 (前進)';
            gearIndicatorPill.className = 'gear-indicator-pill D';
        } else if (currentGear === 'R') {
            btnGearR.classList.add('active');
            gearIndicatorPill.textContent = 'R 檔 (倒退)';
            gearIndicatorPill.className = 'gear-indicator-pill R';
        }

        if (isBrakeHeld) {
            brakePedal.classList.remove('released');
            brakePedal.classList.add('auto-held');
            pedalIcon.textContent = '🛑';
            pedalTitle.textContent = '已煞停';
            pedalSubText.textContent = '▶ 點一下放開煞車起步';
        } else {
            brakePedal.classList.remove('auto-held');
            brakePedal.classList.add('released');
            pedalIcon.textContent = '🚗';
            pedalTitle.textContent = '怠速滑行中';
            pedalSubText.textContent = '🛑 點一下立即煞停';
        }
    }

    function applyRemoteState(gear, braking) {
        currentGear = gear;
        isBrakeHeld = gear === 'P' ? true : !!braking;
        renderGearAndBrakeUI();
    }

    // 檔位切換處理 (D/R/P 明確送出完整控制狀態)
    function selectGear(gear) {
        currentGear = gear;
        if (gear === 'P') {
            isBrakeHeld = true;
        }
        renderGearAndBrakeUI();
        syncAllStateToHost();
    }

    btnGearP.addEventListener('click', () => selectGear('P'));
    btnGearD.addEventListener('click', () => selectGear('D'));
    btnGearR.addEventListener('click', () => selectGear('R'));

    // 煞車踏板：純點擊切換 (點擊一下立刻煞停 / 再點一下立刻放開，完全不受按壓秒數影響)
    brakePedal.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const now = Date.now();
        if (now - lastBrakeTapTime < 150) return; // 防連點抖動
        lastBrakeTapTime = now;

        if (currentGear === 'P') {
            // 在 P 檔提醒先打入 D 或 R 檔
            pedalSubText.textContent = '⚠️ 請先切換 D 或 R 檔！';
            if (navigator.vibrate) navigator.vibrate(50);
            setTimeout(renderGearAndBrakeUI, 1000);
            return;
        }

        isBrakeHeld = !isBrakeHeld;
        renderGearAndBrakeUI();
        syncAllStateToHost();
        if (navigator.vibrate) navigator.vibrate(30);
    });

    // 陀螺儀體感事件處理 (橫握與直握自適應)
    function handleDeviceOrientation(e) {
        if (!gyroEnabled) return;

        let rawAngle = 0;
        const orientation = window.orientation || (screen.orientation ? screen.orientation.angle : 0) || 0;

        if (orientation === 90 || orientation === -90) {
            rawAngle = e.beta;
        } else {
            rawAngle = e.gamma;
        }

        if (rawAngle === null || rawAngle === undefined) return;

        if (lastRawAngle === null) {
            lastRawAngle = rawAngle;
            return;
        }

        let delta = rawAngle - lastRawAngle;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;

        lastRawAngle = rawAngle;

        const sensitivity = 1.35;
        updateWheelUI(currentAngle + delta * sensitivity);
    }

    // 請求陀螺儀權限 (iOS 13+ 必備)
    async function requestGyroPermission() {
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
            try {
                const response = await DeviceOrientationEvent.requestPermission();
                if (response === 'granted') {
                    gyroEnabled = true;
                    btnEnableGyro.classList.add('primary');
                    btnEnableGyro.querySelector('.btn-txt').textContent = '體感運作中';
                    window.addEventListener('deviceorientation', handleDeviceOrientation, true);
                } else {
                    alert('未取得陀螺儀權限，可直接在螢幕上滑動方向盤');
                }
            } catch (err) {
                console.error(err);
                alert('陀螺儀啟動失敗，請使用觸控模式');
            }
        } else {
            gyroEnabled = true;
            btnEnableGyro.classList.add('primary');
            btnEnableGyro.querySelector('.btn-txt').textContent = '體感運作中';
            window.addEventListener('deviceorientation', handleDeviceOrientation, true);
        }
    }

    btnEnableGyro.addEventListener('click', requestGyroPermission);

    // 觸控方向盤備用拖曳 (獨立追蹤 pointerId，避免與按煞車/換檔手指衝突)
    function getTouchAngle(touch, elem) {
        const rect = elem.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        return Math.atan2(touch.clientY - centerY, touch.clientX - centerX) * 180 / Math.PI;
    }

    virtualWheel.addEventListener('pointerdown', (e) => {
        if (wheelPointerId !== null) return;
        wheelPointerId = e.pointerId;
        touchStartAngle = getTouchAngle(e, virtualWheel);
        wheelAngleOnTouchStart = currentAngle;
        e.preventDefault();
    });

    window.addEventListener('pointermove', (e) => {
        if (e.pointerId !== wheelPointerId) return;
        const currentTouchAngle = getTouchAngle(e, virtualWheel);
        let diff = currentTouchAngle - touchStartAngle;
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;

        updateWheelUI(wheelAngleOnTouchStart + diff * 1.5);
    });

    const endWheelDrag = (e) => {
        if (e.pointerId === wheelPointerId) {
            wheelPointerId = null;
        }
    };

    window.addEventListener('pointerup', endWheelDrag);
    window.addEventListener('pointercancel', endWheelDrag);

    // 一鍵校準 (歸零)
    btnCalibrate.addEventListener('click', () => {
        lastRawAngle = null;
        updateWheelUI(0);
    });

    // 一鍵重置回起點 (重置方向盤歸零、切回 P 檔、啟動煞停)
    btnReset.addEventListener('click', () => {
        lastRawAngle = null;
        updateWheelUI(0);
        currentGear = 'P';
        isBrakeHeld = true;
        renderGearAndBrakeUI();
        if (peerClient) {
            peerClient.send({ type: 'reset' });
        }
    });

    // 初始進入狀態：P 檔、煞停鎖定
    renderGearAndBrakeUI();
});
