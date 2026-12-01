// Car Kinematics & Driver Geometry
// 規格以台灣教練車最常見的 Toyota Vios 為基準
// 採用標準 Three.js 右手坐標系：局部 -Z 為車頭前方、+X 為車身右側、-X 為車身左側

class TrainerCar {
    constructor() {
        this.length = 4.41;
        this.width = 1.70;
        this.wheelbase = 2.55; // 前後軸距 L
        this.wheelTrack = 1.48; // 輪距

        this.maxWheelAngleDeg = 540; // 1.5 圈 = 540 度
        this.maxSteerAngleRad = 36 * Math.PI / 180; // 前輪最大打到底約 36 度

        this.reset();
    }

    reset() {
        // 起點位於入口直線 (z = +7.0)，朝 -Z 方向行駛 (heading = 0)
        this.x = 0;
        this.z = 7.0;
        this.heading = 0;

        this.steeringWheelAngle = 0;
        this.targetSteeringWheelAngle = 0;
        this.gear = 'P'; // 預設 P 檔停車，避免重置時暴衝
        this.isBraking = true; // 預設煞車鎖定，準備好再放開出發
        this.speed = 0;

        // 台灣駕訓班標準爬行微速 (約 1.8 km/h，讓學員充分練習看點與轉圈)
        this.creepSpeedD = 0.52;
        this.creepSpeedR = -0.42;
        this.speedMultiplier = 1.0;

        this.isPressed = false;
        this.pressedDetails = {
            fl: false,
            fr: false,
            rl: false,
            rr: false
        };

        this.trajectory = [];
    }

    setSteeringWheelAngle(deg) {
        this.steeringWheelAngle = Math.max(-this.maxWheelAngleDeg, Math.min(this.maxWheelAngleDeg, deg));
    }

    setGear(gear) {
        if (gear === 'P' || gear === 'D' || gear === 'R') {
            this.gear = gear;
            if (gear === 'P') {
                this.speed = 0;
            }
        }
    }

    setBrake(pressed) {
        this.isBraking = !!pressed;
    }

    getFrontWheelSteerAngle() {
        const ratio = this.steeringWheelAngle / this.maxWheelAngleDeg;
        return ratio * this.maxSteerAngleRad;
    }

    update(dt) {
        let targetSpeed = 0;
        if (this.gear === 'D' && !this.isBraking) {
            targetSpeed = this.creepSpeedD * this.speedMultiplier;
        } else if (this.gear === 'R' && !this.isBraking) {
            targetSpeed = this.creepSpeedR * this.speedMultiplier;
        } else {
            targetSpeed = 0;
        }

        const accelRate = (targetSpeed === 0) ? 14 : 6;
        this.speed += (targetSpeed - this.speed) * Math.min(1, dt * accelRate);
        if (Math.abs(this.speed) < 0.005) this.speed = 0;

        const steerRad = this.getFrontWheelSteerAngle();
        const dist = this.speed * dt;

        if (Math.abs(dist) > 0.0001) {
            // heading = 0 朝 -Z；Three.js rotation.y = heading 時，正 heading 逆時針向左轉
            // steerRad < 0 (向左打方向盤) 且前進 (dist > 0) 時，heading 增加
            const dHeading = -(dist / this.wheelbase) * Math.tan(steerRad);
            this.heading += dHeading;

            this.x -= dist * Math.sin(this.heading);
            this.z -= dist * Math.cos(this.heading);

            if (this.trajectory.length === 0 ||
                Math.hypot(this.x - this.trajectory[this.trajectory.length - 1].x,
                           this.z - this.trajectory[this.trajectory.length - 1].z) > 0.25) {
                this.trajectory.push({ x: this.x, z: this.z });
                if (this.trajectory.length > 500) this.trajectory.shift();
            }
        }
    }

    // 局部坐標轉世界坐標 (對應 Three.js rotation.y = this.heading)
    localToWorld(localX, localZ) {
        const cosH = Math.cos(this.heading);
        const sinH = Math.sin(this.heading);
        return {
            x: this.x + (localX * cosH + localZ * sinH),
            z: this.z + (-localX * sinH + localZ * cosH)
        };
    }

    // 計算倒車時後輪動態預測引導線 (與 car.update 運動學完全一致)
    getReverseGuidelines(maxDist = 5.0, numSteps = 16) {
        const steerRad = this.getFrontWheelSteerAngle();
        const cosH = Math.cos(this.heading);
        const sinH = Math.sin(this.heading);
        const halfTrack = this.wheelTrack / 2;
        const rearLocalZ = this.wheelbase / 2; // 車尾方向為 +Z

        const leftPts = [];
        const rightPts = [];

        if (Math.abs(steerRad) < 0.008) {
            for (let i = 0; i <= numSteps; i++) {
                const s = -(maxDist * i / numSteps); // 倒車位移為負
                const midX = this.x - s * sinH;
                const midZ = this.z - s * cosH;
                const rearX = midX + rearLocalZ * sinH;
                const rearZ = midZ + rearLocalZ * cosH;
                leftPts.push({ x: rearX - halfTrack * cosH, z: rearZ + halfTrack * sinH });
                rightPts.push({ x: rearX + halfTrack * cosH, z: rearZ - halfTrack * sinH });
            }
        } else {
            // 車輛中心點的瞬時轉彎半徑 R (正值表示 ICR 在右側 +X)
            const R = this.wheelbase / Math.tan(steerRad);
            const icrX = this.x + R * cosH;
            const icrZ = this.z - R * sinH;

            for (let i = 0; i <= numSteps; i++) {
                const s = -(maxDist * i / numSteps);
                const dTheta = -s / R;
                const curH = this.heading + dTheta;
                const curCosH = Math.cos(curH);
                const curSinH = Math.sin(curH);

                const midX = icrX - R * curCosH;
                const midZ = icrZ + R * curSinH;
                const rearX = midX + rearLocalZ * curSinH;
                const rearZ = midZ + rearLocalZ * curCosH;

                leftPts.push({
                    x: rearX - halfTrack * curCosH,
                    z: rearZ + halfTrack * curSinH
                });
                rightPts.push({
                    x: rearX + halfTrack * curCosH,
                    z: rearZ - halfTrack * curSinH
                });
            }
        }

        return { leftTrack: leftPts, rightTrack: rightPts };
    }

    getTireWorldPositions() {
        const halfTrack = this.wheelTrack / 2;
        const frontAxleZ = -this.wheelbase / 2; // 車頭為 -Z
        const rearAxleZ = this.wheelbase / 2;   // 車尾為 +Z

        return {
            fl: this.localToWorld(-halfTrack, frontAxleZ),
            fr: this.localToWorld(halfTrack, frontAxleZ),
            rl: this.localToWorld(-halfTrack, rearAxleZ),
            rr: this.localToWorld(halfTrack, rearAxleZ)
        };
    }

    getDoorHandlePositions() {
        const halfW = this.width / 2;
        const handleZ = -0.15; // 前門把手位於車身前段 (-Z)

        return {
            leftHandle: this.localToWorld(-halfW, handleZ),
            rightHandle: this.localToWorld(halfW, handleZ)
        };
    }

    getDriverEyePosition() {
        // 台灣左駕：駕駛座在左側 (localX = -0.38)，眼睛略在座椅後方 (localZ = +0.35)
        const worldPos = this.localToWorld(-0.38, 0.35);
        return {
            x: worldPos.x,
            y: 1.18,
            z: worldPos.z,
            heading: this.heading
        };
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = TrainerCar;
}
