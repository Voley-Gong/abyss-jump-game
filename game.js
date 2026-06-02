// ============================================================
// 深渊跳跃 (Abyss Jump) - SCAMPER Substitute 游戏原型
// Phaser 3 实现
// ============================================================

const GAME_WIDTH = 480;
const GAME_HEIGHT = 720;

// ---- 游戏配置 ----
const CONFIG = {
    n: 5,           // 连续正确n次 → 特效
    m: 3,           // 连续错误m次 → 自动提示
    maxFalls: 3,    // 掉入深渊次数上限 → 传送下一关
    gravity: 600,
    jumpForceBase: 400,
    platformWidth: 80,
    platformHeight: 16,
    playerWidth: 28,
    playerHeight: 36,
    landingTolerance: 0.25,  // 力度容差 25%
    errorAbyssGain: 30,      // 每次错误深渊加深像素
};

// ---- 全局状态 ----
let gameState = {
    level: 1,
    abyssDepth: 0,
    fallCount: 0,
    comboCorrect: 0,
    comboWrong: 0,
    score: 0,
    isCharging: false,
    chargeStart: 0,
    currentPlatformIndex: 0,
    platforms: [],
    correctPowers: [],   // 每段的"正确力度" 0~1
    isJumping: false,
    teleporting: false,
    particles: [],
};

// DOM refs
const hudLevel = document.getElementById('hud-level');
const hudAbyss = document.getElementById('hud-abyss');
const hudCombo = document.getElementById('hud-combo');
const hudDepth = document.getElementById('hud-depth');
const powerBar = document.getElementById('power-bar');
const powerLabel = document.getElementById('power-label');
const messageEl = document.getElementById('message');
const comboDisplay = document.getElementById('combo-display');
const hintDisplay = document.getElementById('hint-display');
const startScreen = document.getElementById('start-screen');
const startBtn = document.getElementById('start-btn');
const container = document.getElementById('game-container');

// ---- Phaser Scene ----
class GameScene extends Phaser.Scene {
    constructor() {
        super({ key: 'GameScene' });
    }

    create() {
        const w = this.scale.width;
        const h = this.scale.height;

        // 背景 - 渐变深渊
        this.bgGraphics = this.add.graphics();
        this.drawBackground(w, h);

        // 星星背景
        this.stars = [];
        for (let i = 0; i < 60; i++) {
            const star = this.add.circle(
                Phaser.Math.Between(0, w),
                Phaser.Math.Between(0, h),
                Phaser.Math.Between(1, 3),
                0xffffff,
                Phaser.Math.FloatBetween(0.2, 0.6)
            );
            this.stars.push(star);
        }

        // 深渊粒子效果
        this.abyssParticles = this.add.graphics();

        // 生成平台
        this.platformGroup = this.add.group();
        this.generatePlatforms(w, h);

        // 玩家
        this.player = this.add.rectangle(
            0, 0, CONFIG.playerWidth, CONFIG.playerHeight,
            0x7b5cff, 1
        );
        // 玩家眼睛
        this.playerEyes = this.add.rectangle(0, 0, CONFIG.playerWidth - 10, 6, 0x00d4ff, 0.9);
        this.placePlayerOnPlatform(0);

        // 玩家影子
        this.playerShadow = this.add.ellipse(0, 0, CONFIG.playerWidth + 10, 8, 0x000000, 0.3);

        // 特效粒子
        this.effectGraphics = this.add.graphics();

        // 输入
        this.spaceKey = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE);
        this.input.on('pointerdown', () => this.startCharge());
        this.input.on('pointerup', () => this.releaseJump());

        this.spaceKey.on('down', () => this.startCharge());
        this.spaceKey.on('up', () => this.releaseJump());

        // 跳跃物理
        this.jumpVelocity = { x: 0, y: 0 };
        this.playerPos = { x: this.player.x, y: this.player.y };
        this.playerVel = { x: 0, y: 0 };

        // 力度条颜色
        this.updatePowerBar(0);

        this.showMessage('关卡 ' + gameState.level, 1500);

        // 动画引用
        this.tweenRefs = [];
    }

    drawBackground(w, h) {
        this.bgGraphics.clear();
        // 从深蓝到黑暗的渐变
        const depthRatio = Math.min(gameState.abyssDepth / 500, 1);
        for (let i = 0; i < h; i += 4) {
            const t = i / h;
            const r = Math.floor(10 * (1 - t * depthRatio));
            const g = Math.floor(10 + 20 * (1 - t) * (1 - depthRatio));
            const b = Math.floor(30 + 30 * (1 - t) * (1 - depthRatio * 0.5));
            this.bgGraphics.fillStyle(Phaser.Display.Color.GetColor(r, g, b), 1);
            this.bgGraphics.fillRect(0, i, w, 4);
        }

        // 深渊底部发光
        if (gameState.abyssDepth > 0) {
            const glowAlpha = Math.min(depthRatio * 0.4, 0.4);
            this.bgGraphics.fillStyle(0xff2244, glowAlpha);
            this.bgGraphics.fillRect(0, h - 60, w, 60);
        }
    }

    generatePlatforms(w, h) {
        gameState.platforms = [];
        gameState.correctPowers = [];

        const numPlatforms = 8;
        const startY = h - 120;
        const gapY = 70;

        for (let i = 0; i < numPlatforms; i++) {
            const x = Phaser.Math.Between(60, w - 60);
            const y = startY - i * gapY;
            const pw = CONFIG.platformWidth + Phaser.Math.Between(-15, 15);

            const plat = this.add.rectangle(x, y, pw, CONFIG.platformHeight, 0x3b8bff, 1);
            // 平台高光
            const highlight = this.add.rectangle(x, y - 2, pw - 4, 3, 0x6bb5ff, 0.6);

            this.platformGroup.add(plat);

            gameState.platforms.push({
                x, y, width: pw,
                rect: plat,
                highlight,
                landed: i === 0,
            });

            // 计算这段的"正确力度"(0~1)
            if (i > 0) {
                const prev = gameState.platforms[i - 1];
                const dx = x - prev.x;
                const dy = y - prev.y;  // 负值 (向上)
                const dist = Math.sqrt(dx * dx + dy * dy);
                // 力度映射: 距离越大需要的力度越大, 方向由dx决定
                const power = Phaser.Math.Clamp(dist / 500, 0.15, 0.95);
                gameState.correctPowers.push(power);
            }
        }
    }

    placePlayerOnPlatform(index) {
        const plat = gameState.platforms[index];
        if (!plat) return;
        this.player.x = plat.x;
        this.player.y = plat.y - CONFIG.platformHeight / 2 - CONFIG.playerHeight / 2;
        this.playerPos.x = this.player.x;
        this.playerPos.y = this.player.y;
        this.playerVel.x = 0;
        this.playerVel.y = 0;
        gameState.isJumping = false;
        this.updateShadow();
    }

    startCharge() {
        if (gameState.isJumping || gameState.teleporting) return;
        gameState.isCharging = true;
        gameState.chargeStart = this.time.now;
    }

    releaseJump() {
        if (!gameState.isCharging || gameState.isJumping || gameState.teleporting) return;
        gameState.isCharging = false;

        // 计算力度 0~1
        const chargeTime = (this.time.now - gameState.chargeStart) / 1000;
        const rawPower = (chargeTime * 1.2) % 2;  // 0~1~0 oscillation
        const power = rawPower < 1 ? rawPower : 2 - rawPower;

        this.doJump(power);
    }

    doJump(power) {
        gameState.isJumping = true;
        const nextIdx = gameState.currentPlatformIndex + 1;
        if (nextIdx >= gameState.platforms.length) return;

        const current = gameState.platforms[gameState.currentPlatformIndex];
        const target = gameState.platforms[nextIdx];
        const correctPower = gameState.correctPowers[gameState.currentPlatformIndex] || 0.5;

        // 计算跳跃方向
        const dx = target.x - current.x;
        const dy = target.y - current.y;

        // 跳跃力度 = power * base
        const jumpSpeed = CONFIG.jumpForceBase * (0.5 + power);

        // 方向
        const angle = Math.atan2(dy, dx);
        this.playerVel.x = Math.cos(angle) * jumpSpeed * 0.7;
        this.playerVel.y = -jumpSpeed;  // 向上

        // 水平修正 - 偏向目标
        this.playerVel.x += dx * 0.8;

        // 判定
        const diff = Math.abs(power - correctPower);
        const tolerance = CONFIG.landingTolerance;
        let landed = false;

        // 预判落点
        // 简化：用力度差异判断是否成功着陆
        if (diff < tolerance) {
            landed = true;
        } else if (diff < tolerance * 2) {
            // 差一点，50%概率
            landed = Math.random() < 0.5;
        }

        // 跳跃动画
        this.tweens.addCounter({
            from: 0,
            to: 1,
            duration: 500 + power * 300,
            ease: 'Quad.easeOut',
            onUpdate: (tween) => {
                const t = tween.getValue();
                this.playerPos.x = current.x + (target.x - current.x) * t;
                if (landed) {
                    // 抛物线 - 成功
                    const arcHeight = 80 + power * 60;
                    const yTarget = target.y - CONFIG.platformHeight / 2 - CONFIG.playerHeight / 2;
                    const yStart = current.y - CONFIG.platformHeight / 2 - CONFIG.playerHeight / 2;
                    this.playerPos.y = yStart + (yTarget - yStart) * t - Math.sin(t * Math.PI) * arcHeight;
                } else {
                    // 抛物线 - 失败，落偏
                    const offsetX = (power - correctPower) * 200 * (Math.random() > 0.5 ? 1 : -1);
                    const finalX = target.x + offsetX;
                    this.playerPos.x = current.x + (finalX - current.x) * t;
                    const arcHeight = 80 + power * 60;
                    const yBase = current.y + 100;  // 落到平台下方
                    const yStart = current.y - CONFIG.platformHeight / 2 - CONFIG.playerHeight / 2;
                    this.playerPos.y = yStart + (yBase - yStart) * t - Math.sin(t * Math.PI * 0.7) * arcHeight;
                }
                this.player.x = this.playerPos.x;
                this.player.y = this.playerPos.y;
                this.updateShadow();
            },
            onComplete: () => {
                if (landed) {
                    this.onLanded(nextIdx, power, correctPower);
                } else {
                    this.onMissed(power, correctPower);
                }
            }
        });
    }

    onLanded(platformIndex, power, correctPower) {
        gameState.currentPlatformIndex = platformIndex;
        gameState.comboCorrect++;
        gameState.comboWrong = 0;

        // 标记平台
        gameState.platforms[platformIndex].rect.setFillStyle(0x00cc66);
        gameState.platforms[platformIndex].landed = true;

        // 得分
        const accuracy = 1 - Math.abs(power - correctPower) / correctPower;
        gameState.score += Math.floor(100 * accuracy * (1 + gameState.comboCorrect * 0.1));

        // 连击特效
        if (gameState.comboCorrect >= CONFIG.n) {
            this.triggerSpecialEffect();
        }

        // 更新HUD
        this.updateHUD();

        // 检查是否通关
        if (platformIndex >= gameState.platforms.length - 1) {
            this.time.delayedCall(500, () => this.levelComplete());
        }
    }

    onMissed(power, correctPower) {
        gameState.comboWrong++;
        gameState.comboCorrect = 0;

        // 深渊加深
        gameState.abyssDepth += CONFIG.errorAbyssGain;
        this.drawBackground(this.scale.width, this.scale.height);

        // 掉入深渊检测
        gameState.fallCount++;

        if (gameState.fallCount >= CONFIG.maxFalls) {
            this.showMessage('🌀 掉入深渊3次！传送下一关...', 2000);
            this.time.delayedCall(2000, () => this.teleportNextLevel());
            return;
        }

        // 连续错误提示
        if (gameState.comboWrong >= CONFIG.m) {
            this.showHint(correctPower);
        }

        this.showMessage('❌ 失误！深渊加深...', 1000);

        // 回到当前平台
        this.time.delayedCall(1000, () => {
            this.placePlayerOnPlatform(gameState.currentPlatformIndex);
            gameState.isJumping = false;
        });

        this.updateHUD();
    }

    triggerSpecialEffect() {
        this.showMessage('⭐ 完美连击 x' + gameState.comboCorrect + '！', 1500);
        // 粒子爆发
        for (let i = 0; i < 20; i++) {
            const p = this.add.circle(
                this.player.x, this.player.y,
                Phaser.Math.Between(2, 5),
                Phaser.Display.Color.IntegerToColor(
                    [0xffd700, 0xff6600, 0x00d4ff, 0x7b5cff][Math.floor(Math.random() * 4)]
                ).color,
                0.8
            );
            this.tweens.add({
                targets: p,
                x: p.x + Phaser.Math.Between(-80, 80),
                y: p.y + Phaser.Math.Between(-100, 30),
                alpha: 0,
                scale: 0,
                duration: Phaser.Math.Between(400, 900),
                ease: 'Power2',
                onComplete: () => p.destroy(),
            });
        }
        // 加分
        gameState.score += gameState.comboCorrect * 50;
    }

    showHint(correctPower) {
        const percent = Math.round(correctPower * 100);
        hintDisplay.textContent = `💡 提示：试试 ${percent}% 的力度`;
        hintDisplay.classList.add('show');
        this.time.delayedCall(3000, () => hintDisplay.classList.remove('show'));
    }

    showMessage(text, duration) {
        messageEl.textContent = text;
        messageEl.classList.add('show');
        this.time.delayedCall(duration, () => messageEl.classList.remove('show'));
    }

    updateShadow() {
        this.playerShadow.x = this.player.x;
        // 影子在最近平台下方
        let nearestY = this.scale.height;
        for (const p of gameState.platforms) {
            if (p.y > this.player.y && p.y < nearestY) {
                nearestY = p.y;
            }
        }
        this.playerShadow.y = nearestY + 2;
    }

    updateHUD() {
        hudLevel.textContent = gameState.level;
        hudAbyss.textContent = gameState.fallCount;
        hudCombo.textContent = gameState.comboCorrect;
        hudDepth.textContent = Math.floor(gameState.abyssDepth);

        if (gameState.comboCorrect >= 2) {
            comboDisplay.textContent = '🔥 ' + gameState.comboCorrect + ' 连击！';
            comboDisplay.classList.add('show');
        } else {
            comboDisplay.classList.remove('show');
        }
    }

    updatePowerBar(power) {
        powerBar.style.width = (power * 100) + '%';
        // 颜色: 绿→黄→红
        if (power < 0.4) {
            powerBar.style.background = `linear-gradient(90deg, #00cc66, #44ff88)`;
        } else if (power < 0.7) {
            powerBar.style.background = `linear-gradient(90deg, #ffaa00, #ffcc44)`;
        } else {
            powerBar.style.background = `linear-gradient(90deg, #ff4444, #ff6666)`;
        }
    }

    levelComplete() {
        this.showMessage('✅ 关卡 ' + gameState.level + ' 通关！', 2000);
        gameState.level++;
        gameState.score += 500;
        this.time.delayedCall(2500, () => this.restartLevel());
    }

    teleportNextLevel() {
        gameState.teleporting = true;
        gameState.level++;
        gameState.fallCount = 0;
        gameState.comboCorrect = 0;
        gameState.comboWrong = 0;
        // 深渊深度保留（跨关卡累积）

        this.time.delayedCall(500, () => {
            gameState.teleporting = false;
            this.restartLevel();
        });
    }

    restartLevel() {
        gameState.currentPlatformIndex = 0;
        gameState.isJumping = false;
        gameState.isCharging = false;

        // 清理旧平台
        this.platformGroup.clear(true, true);
        gameState.platforms = [];

        // 重新生成
        this.generatePlatforms(this.scale.width, this.scale.height);
        this.placePlayerOnPlatform(0);
        this.drawBackground(this.scale.width, this.scale.height);
        this.updateHUD();
        this.showMessage('关卡 ' + gameState.level, 1500);
    }

    update(time, delta) {
        // 力度条更新
        if (gameState.isCharging) {
            const chargeTime = (time - gameState.chargeStart) / 1000;
            const rawPower = (chargeTime * 1.2) % 2;
            const power = rawPower < 1 ? rawPower : 2 - rawPower;
            this.updatePowerBar(power);
        } else {
            this.updatePowerBar(0);
        }

        // 星星闪烁
        for (const star of this.stars) {
            star.alpha += (Math.random() - 0.5) * 0.02;
            star.alpha = Phaser.Math.Clamp(star.alpha, 0.1, 0.8);
        }

        // 玩家呼吸效果（静止时）
        if (!gameState.isJumping && !gameState.isCharging) {
            this.player.scaleY = 1 + Math.sin(time * 0.005) * 0.03;
        }

        // 眼睛跟随
        this.playerEyes.x = this.player.x;
        this.playerEyes.y = this.player.y - 4;
    }
}

// ---- Phaser Config ----
const phaserConfig = {
    type: Phaser.AUTO,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    parent: 'game-container',
    backgroundColor: '#0a0a1a',
    physics: {
        default: 'arcade',
        arcade: { gravity: { y: 0 }, debug: false }
    },
    scene: [GameScene],
    scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    input: {
        keyboard: true,
        mouse: true,
        touch: true,
    }
};

// ---- 启动 ----
let game;

startBtn.addEventListener('click', () => {
    startScreen.style.display = 'none';
    if (!game) {
        game = new Phaser.Game(phaserConfig);
    }
});

// 防止空格滚动页面
window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') e.preventDefault();
});
