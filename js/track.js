// S-Curve Track Definition and Collision Geometry
// 台灣駕訓班標準 S 型彎道 (曲線進退：先左彎、後右彎)
// 採用標準 Three.js 右手坐標系：+X 為右、-X 為左、+Y 為上、-Z 為前進方向

class SCurveTrack {
    constructor() {
        this.laneWidth = 3.8; // 車道寬度約 3.8 公尺 (考驗標準約 3.5~3.8m)
        this.sampleCount = 600;
        this.centerPoints = [];
        this.leftBorder = [];
        this.rightBorder = [];
        this.curbWidth = 0.3; // 安全島/黑管寬度
        this.generateTrack();
    }

    generateTrack() {
        // 建立 S 型彎道中心線 (依台灣標準考照動線：先左彎、後右彎，入口與出口同向平行)
        const points = [];

        // 1. 起跑區直線 (長度 8m，從 z = +8 朝 -Z 前進至 z = 0)
        for (let i = 0; i <= 40; i++) {
            points.push({ x: 0, z: 8.0 - i * 0.2 });
        }

        // 2. 第一個彎道 (向左彎，半徑 R1 = 7.5m，轉 110 度)
        const R1 = 7.5;
        const center1 = { x: -R1, z: 0 };
        const sweep1 = (110 * Math.PI / 180);
        const steps1 = 120;
        for (let i = 1; i <= steps1; i++) {
            const angle = sweep1 * i / steps1;
            points.push({
                x: center1.x + R1 * Math.cos(angle),
                z: center1.z - R1 * Math.sin(angle)
            });
        }

        // 取得彎道1結束點與切線
        const endP1 = points[points.length - 1];
        const tangent1 = {
            x: -Math.sin(sweep1),
            z: -Math.cos(sweep1)
        };

        // 3. 第二個反向彎道 (向右彎，半徑 R2 = 7.5m，轉 110 度)
        // 在 (x, -z) 平面中，切線 (tx, tz) 的右側法線為 (-tz, tx)
        const R2 = 7.5;
        const normRight = { x: -tangent1.z, z: tangent1.x };
        const center2 = {
            x: endP1.x + normRight.x * R2,
            z: endP1.z + normRight.z * R2
        };
        const startAngle2 = Math.atan2(endP1.z - center2.z, endP1.x - center2.x);
        const sweep2 = (110 * Math.PI / 180); // 順時針向右彎
        const steps2 = 120;
        for (let i = 1; i <= steps2; i++) {
            const angle = startAngle2 + (sweep2 * i / steps2);
            points.push({
                x: center2.x + R2 * Math.cos(angle),
                z: center2.z + R2 * Math.sin(angle)
            });
        }

        // 4. 出口直線 (長度 8m，朝 -Z 前行至終點停止線)
        const endP2 = points[points.length - 1];
        const prevP = points[points.length - 2];
        const exitDir = {
            x: endP2.x - prevP.x,
            z: endP2.z - prevP.z
        };
        const len = Math.hypot(exitDir.x, exitDir.z) || 1;
        const exitNorm = { x: exitDir.x / len, z: exitDir.z / len };

        for (let d = 0.2; d <= 8.001; d += 0.2) {
            points.push({
                x: endP2.x + exitNorm.x * d,
                z: endP2.z + exitNorm.z * d
            });
        }

        this.centerPoints = points;
        this.computeBorders();
    }

    computeBorders() {
        const halfW = this.laneWidth / 2;
        this.leftBorder = [];
        this.rightBorder = [];

        for (let i = 0; i < this.centerPoints.length; i++) {
            const pNext = this.centerPoints[Math.min(i + 1, this.centerPoints.length - 1)];
            const pPrev = this.centerPoints[Math.max(i - 1, 0)];
            const dx = pNext.x - pPrev.x;
            const dz = pNext.z - pPrev.z;
            const len = Math.hypot(dx, dz) || 1;

            // 前進方向為 (dx, dz)，左側法線為 (dz, -dx)
            const nx = dz / len;
            const nz = -dx / len;

            const cur = this.centerPoints[i];
            this.leftBorder.push({
                x: cur.x + nx * halfW,
                z: cur.z + nz * halfW
            });
            this.rightBorder.push({
                x: cur.x - nx * halfW,
                z: cur.z - nz * halfW
            });
        }
    }

    checkTireCollision(tirePos) {
        let minLeftDist = Infinity;
        let minRightDist = Infinity;

        for (let i = 0; i < this.leftBorder.length - 1; i++) {
            const dist = this.distToSegment(tirePos, this.leftBorder[i], this.leftBorder[i + 1]);
            if (dist < minLeftDist) minLeftDist = dist;
        }

        for (let i = 0; i < this.rightBorder.length - 1; i++) {
            const dist = this.distToSegment(tirePos, this.rightBorder[i], this.rightBorder[i + 1]);
            if (dist < minRightDist) minRightDist = dist;
        }

        const hitThreshold = 0.15;
        const isColliding = (minLeftDist <= hitThreshold || minRightDist <= hitThreshold);

        return {
            isColliding: isColliding,
            pressedSide: minLeftDist <= hitThreshold ? 'left' : (minRightDist <= hitThreshold ? 'right' : null),
            minLeftDist: minLeftDist,
            minRightDist: minRightDist
        };
    }

    distToSegment(p, a, b) {
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const l2 = dx * dx + dz * dz;
        if (l2 === 0) return Math.hypot(p.x - a.x, p.z - a.z);
        let t = ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2;
        t = Math.max(0, Math.min(1, t));
        const projX = a.x + t * dx;
        const projZ = a.z + t * dz;
        return Math.hypot(p.x - projX, p.z - projZ);
    }

    getNearestIndex(x, z) {
        let minDist = Infinity;
        let bestIdx = 0;
        for (let i = 0; i < this.centerPoints.length; i++) {
            const p = this.centerPoints[i];
            const d = Math.hypot(x - p.x, z - p.z);
            if (d < minDist) {
                minDist = d;
                bestIdx = i;
            }
        }
        return { index: bestIdx, distance: minDist };
    }

    getZoneInfo(x, z) {
        const { index } = this.getNearestIndex(x, z);
        const total = Math.max(1, this.centerPoints.length - 1);
        if (index <= 45) {
            return { zone: 'ENTRANCE', title: '入口直行區', index: index, progress: index / total };
        } else if (index < 145) {
            return { zone: 'CURVE1_LEFT', title: '第一彎（向左打滿）', index: index, progress: index / total };
        } else if (index < 175) {
            return { zone: 'TRANSITION', title: '交接回正區', index: index, progress: index / total };
        } else if (index < 275) {
            return { zone: 'CURVE2_RIGHT', title: '第二彎（向右打滿）', index: index, progress: index / total };
        } else {
            return { zone: 'EXIT', title: '出口停止線區', index: index, progress: index / total };
        }
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = SCurveTrack;
}
