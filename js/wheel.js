// Mobile Steering Wheel Controller Logic
// 手機端控制器：3D 旋轉矩陣連續 540° 體感、靈敏度切換 (1x/3x/6x)、P/D/R 檔位、純點擊煞車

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
    const btnSensitivity = document.getElementById('btn-sensitivity');

    // 控制器狀態
    let currentAngle = 0; // -540 ~ +540 度 (負值向左，正值向右)
    const maxAngle = 540;
    let prevRotMatrix = null;
    let gyroEnabled = false;

    // 靈敏度模式：1x (真實1.5圈，需直向鎖定), 3x (轉180°打滿), 6x (微轉±90°即打滿，防橫屏翻轉)
    const sensitivityModes = [
        { scale: 1.0, label: '靈敏度: 1x 真實' },
        { scale: 3.0, label: '靈敏度: 3x 省力' },
        { scale: 6.0, label: '靈敏度: 6x 防翻轉' }
    ];
    let sensitivityIndex = 0;

    let wheelPointerId = null;
    let touchStartAngle = 0;
    let wheelAngleOnTouchStart = 0;

    let currentGear = 'P';
    let isBrakeHeld = true;
    let lastBrakeTapTime = 0;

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
                        navigator.vibrate(120);
                    }
                    if (data.gear && (data.gear !== currentGear || (typeof data.isBraking === 'boolean' && data.isBraking !== isBrakeHeld))) {
                        applyRemoteState(data.gear, typeof data.isBraking === 'boolean' ? data.isBraking : isBrakeHeld);
                    }
                } else if (data.type === 'sync_state') {
                    applyRemoteState(data.gear || currentGear, typeof data.isBraking === 'boolean' ? data.isBraking : isBrakeHeld);
                } else if (data.type === 'status_reset') {
                    prevRotMatrix = null;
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

    // 煞車踏板：純點擊切換
    brakePedal.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const now = Date.now();
        if (now - lastBrakeTapTime < 150) return;
        lastBrakeTapTime = now;

        if (currentGear === 'P') {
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

    // ========================================================
    // 3D 旋轉矩陣連續體感演算法 (徹底消除 90° 卡死與螢幕旋轉跳動)
    // ========================================================
    function eulerToRotationMatrix(alphaDeg, betaDeg, gammaDeg) {
        const deg2rad = Math.PI / 180;
        const a = (alphaDeg || 0) * deg2rad;
        const b = (betaDeg || 0) * deg2rad;
        const g = (gammaDeg || 0) * deg2rad;

        const ca = Math.cos(a), sa = Math.sin(a);
        const cb = Math.cos(b), sb = Math.sin(b);
        const cg = Math.cos(g), sg = Math.sin(g);

        // W3C DeviceOrientation 旋轉矩陣 R = Rz(alpha) * Rx(beta) * Ry(gamma)
        return [
            [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg],
            [sa * cg + ca * sb * sg,  ca * cb, sa * sg - ca * sb * cg],
            [-cb * sg,                sb,      cb * cg]
        ];
    }

    function handleDeviceOrientation(e) {
        if (!gyroEnabled) return;
        if (e.alpha === null && e.beta === null && e.gamma === null) return;

        const currR = eulerToRotationMatrix(e.alpha, e.beta, e.gamma);
        if (prevRotMatrix === null) {
            prevRotMatrix = currR;
            return;
        }

        // 計算相對旋轉 dR = prevR^T * currR 的 Z 軸分量 (繞手機螢幕法線旋轉)
        // dR[0][0] = dot(col0(prev), col0(curr)), dR[1][0] = dot(col1(prev), col0(curr))
        const dR00 = prevRotMatrix[0][0] * currR[0][0] + prevRotMatrix[1][0] * currR[1][0] + prevRotMatrix[2][0] * currR[2][0];
        const dR10 = prevRotMatrix[0][1] * currR[0][0] + prevRotMatrix[1][1] * currR[1][0] + prevRotMatrix[2][1] * currR[2][0];

        prevRotMatrix = currR;

        // 順時針旋轉為負 Z 軸角度，取負號使向右轉為正值 (+540°)
        const deltaDeg = -Math.atan2(dR10, dR00) * (180 / Math.PI);

        // 過濾極端感應雜訊
        if (Math.abs(deltaDeg) > 45) return;

        const scale = sensitivityModes[sensitivityIndex].scale;
        updateWheelUI(currentAngle + deltaDeg * scale);
    }

    // 靈敏度循環切換
    btnSensitivity.addEventListener('click', () => {
        sensitivityIndex = (sensitivityIndex + 1) % sensitivityModes.length;
        btnSensitivity.querySelector('.btn-txt').textContent = sensitivityModes[sensitivityIndex].label;
        if (navigator.vibrate) navigator.vibrate(25);
    });

    // 請求陀螺儀權限 (iOS 13+ 必備)
    async function requestGyroPermission() {
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
            try {
                const response = await DeviceOrientationEvent.requestPermission();
                if (response === 'granted') {
                    gyroEnabled = true;
                    prevRotMatrix = null;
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
            prevRotMatrix = null;
            btnEnableGyro.classList.add('primary');
            btnEnableGyro.querySelector('.btn-txt').textContent = '體感運作中';
            window.addEventListener('deviceorientation', handleDeviceOrientation, true);
        }
    }

    btnEnableGyro.addEventListener('click', requestGyroPermission);

    // 觸控方向盤備用拖曳 (獨立追蹤 pointerId)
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
        prevRotMatrix = null;
        updateWheelUI(0);
    });

    // 一鍵重置回起點
    btnReset.addEventListener('click', () => {
        prevRotMatrix = null;
        updateWheelUI(0);
        currentGear = 'P';
        isBrakeHeld = true;
        renderGearAndBrakeUI();
        if (peerClient) {
            peerClient.send({ type: 'reset' });
        }
    });

    // 初始進入狀態
    renderGearAndBrakeUI();
});
