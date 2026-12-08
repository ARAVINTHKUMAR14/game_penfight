import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadEnvironmentAndDeskTextures } from './assets.js';
import { DESK_WIDTH, DESK_DEPTH, buildSchoolDeskArena, setupClassroomLighting } from './arena.js';
import { PEN_RADIUS, createPenEntity, createClonePenEntity } from './pen.js';
import { SlingshotAimer } from './slingshot.js';
import { computeCpuShot } from './ai.js';
import { ImpactParticles } from './particles.js';
import { SmallMagicController, SPECIAL_PHASE_SPECS } from './specials.js';
import { SoundManager } from './audio.js';
import {
  POWERS,
  POWER_IDS,
  createInitialPlayerPowerState,
  getEffectiveCooldown,
  tickPlayerCooldowns,
} from './powers.js';
import { ProgressionManager, getUpgradeBonuses } from './progression.js';
import { PatchRoomController } from './online.js';
import { pickOpponentPenType, getPenTypeById } from './pensCatalog.js';

const STORAGE_KEY = 'penfight3d_settings_v1';
export const TURN_TIMER_SECONDS = 30;

const CAMERA_PRESETS = {
  angled: {
    pos: new THREE.Vector3(0, 62.0, 56.0),
    target: new THREE.Vector3(0, 0.2, -3.0),
  },
  top: {
    pos: new THREE.Vector3(0, 92.0, 2.5),
    target: new THREE.Vector3(0, 0, 0),
  },
};

const TEAM_PALETTES = {
  t1: [
    {
      primaryColor: 0x2563eb,
      primaryHex: '#1d6ef5',
      inkColor: 0x1e66ff,
      gripColor: 0x10213e,
      stripeHex: '#93c5fd',
    },
    {
      primaryColor: 0x0284c7,
      primaryHex: '#0284c7',
      inkColor: 0x0ea5e9,
      gripColor: 0x0c243b,
      stripeHex: '#a5f3fc',
    },
    {
      primaryColor: 0x4f46e5,
      primaryHex: '#4f46e5',
      inkColor: 0x6366f1,
      gripColor: 0x1e1b4b,
      stripeHex: '#c7d2fe',
    },
  ],
  t2: [
    {
      primaryColor: 0xe63946,
      primaryHex: '#e63946',
      inkColor: 0xf4223a,
      gripColor: 0x3b1017,
      stripeHex: '#fda4af',
    },
    {
      primaryColor: 0xe11d48,
      primaryHex: '#e11d48',
      inkColor: 0xf43f5e,
      gripColor: 0x4c0519,
      stripeHex: '#fecdd3',
    },
    {
      primaryColor: 0xea580c,
      primaryHex: '#ea580c',
      inkColor: 0xf97316,
      gripColor: 0x431407,
      stripeHex: '#fed7aa',
    },
  ],
};

const TEAM_FORMATIONS = {
  1: {
    t1: [{ x: 0.6, z: 9.5, yaw: Math.PI / 2 - 0.12 }],
    t2: [{ x: -0.6, z: -9.5, yaw: -Math.PI / 2 - 0.12 }],
  },
  2: {
    t1: [
      { x: -10.5, z: 12.0, yaw: Math.PI / 2 - 0.15 },
      { x: 10.5, z: 9.5, yaw: Math.PI / 2 + 0.15 },
    ],
    t2: [
      { x: 10.5, z: -12.0, yaw: -Math.PI / 2 - 0.15 },
      { x: -10.5, z: -9.5, yaw: -Math.PI / 2 + 0.15 },
    ],
  },
  3: {
    t1: [
      { x: -16.0, z: 13.0, yaw: Math.PI / 2 - 0.18 },
      { x: 0.0, z: 9.0, yaw: Math.PI / 2 },
      { x: 16.0, z: 13.0, yaw: Math.PI / 2 + 0.18 },
    ],
    t2: [
      { x: 16.0, z: -13.0, yaw: -Math.PI / 2 - 0.18 },
      { x: 0.0, z: -9.0, yaw: -Math.PI / 2 },
      { x: -16.0, z: -13.0, yaw: -Math.PI / 2 + 0.18 },
    ],
  },
};

export class PenFightGame {
  constructor(ui) {
    this.ui = ui;
    this.sound = new SoundManager();
    this.progression = new ProgressionManager();
    this.roomCtrl = new PatchRoomController();

    this.settings = this._loadSettings();
    this.sound.setSettings(this.settings);

    this.state = 'LOADING'; // TITLE | AIMING | CPU_THINKING | SIMULATING | ROUND_END | MATCH_END | PAUSED
    this.stateBeforePause = 'TITLE';
    this.mode = '2p'; // '2p' | 'cpu' | 'online'
    this.aiDifficulty = 'normal'; // 'easy' | 'normal' | 'hard'
    this.teamSize = 1; // 1 | 2 | 3
    this.targetScore = 3;
    this.scores = { t1: 0, t2: 0 };
    this.roundNumber = 1;
    this.turnTimeLeft = TURN_TIMER_SECONDS;
    this.lastTurnTickWhole = TURN_TIMER_SECONDS;
    this.turnTimerHostSnapAccum = 0;
    this.opponentPoolOffset = 0;

    this.penList = [];
    this.penById = new Map();
    this.activeTeam = 't1';
    this.activePenId = 't1_0';
    this.teamCursors = { t1: 0, t2: 0 };

    this.localTeamId = 't1';
    this.myPeerId = 'local';
    this.onlineMatchMeta = null;
    this.onlineSnapshotAccum = 0;
    this.onlineSnapshotSeq = 0;
    this.remoteTargets = null;

    this.activeShotPower = null;
    this.shockwavePending = false;
    this.shockwaveShooterPenId = null;
    this.shockwaveGraceTimer = 0;
    this.activeClones = [];
    this.hitXpAwardedThisTurn = false;
    this.simElapsed = 0;
    this.settleTimer = 0;
    this.firstFallenTeam = null;
    this.cameraLerp = null;
    this.cinematicCam = null;
    this.shakeIntensity = 0;
    this.cpuTimer = 0;
    this.cpuShotPlan = null;
    this.roundEndTimer = 0;
    this.lastWoodSparkAt = 0;
    this.lastTime = performance.now();

    this._initRendererAndScene();
    this._initPhysics();
    this._bindWindowEvents();
    this._bindOnlineEvents();
  }

  _loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          volume: typeof parsed.volume === 'number' ? parsed.volume : 0.75,
          muted: Boolean(parsed.muted),
          cameraMode: parsed.cameraMode === 'top' ? 'top' : 'angled',
        };
      }
    } catch {
      // Ignore storage errors
    }
    return { volume: 0.75, muted: false, cameraMode: 'angled' };
  }

  _saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage errors
    }
  }

  _initRendererAndScene() {
    const canvas = this.ui.canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1f252e);
    this.scene.fog = new THREE.Fog(0x1e242d, 105, 310);

    this.camera = new THREE.PerspectiveCamera(
      44,
      window.innerWidth / window.innerHeight,
      0.2,
      480,
    );
    const preset = CAMERA_PRESETS[this.settings.cameraMode];
    this.camera.position.copy(preset.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(preset.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minPolarAngle = 0.08;
    this.controls.minDistance = 18.0;
    this.controls.maxDistance = 140.0;
    this.controls.enablePan = false;
    this.controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.update();

    this.quality = window.patch?.quality ?? 'high';
    this.lights = setupClassroomLighting(this.scene, this.quality);
    this.particles = new ImpactParticles(this.scene);
    this.smallMagic = new SmallMagicController(this.particles, this.sound, {
      onCinematicStart: (seq) => this._startCinematicCutin(seq.powerId, seq.pen, seq.dir, seq.spec.windupDur),
      onCinematicEnd: () => this._endCinematicCutin(),
      onExecuteActivePhase: (seq) => this._executeSpecialActivePhase(seq),
      onShockwaveStrikeImpact: (pen, pos) => {
        this.particles.emitWoodSparks(pos, 0.65);
        this.shakeIntensity = Math.min(0.12, Math.max(this.shakeIntensity, 0.06));
      },
      onImpactShake: (maxShake) => {
        this.shakeIntensity = Math.min(0.15, Math.max(this.shakeIntensity, maxShake));
      },
    });
    this.aimer = new SlingshotAimer(this.scene, this.camera, this.renderer.domElement);

    this.composer = new EffectComposer(this.renderer);
    this.composer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.composer.setSize(window.innerWidth, window.innerHeight);

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    // Very moderate cel-shaded anime bloom
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.2,
      0.28,
      0.88,
    );
    this.bloomPass.enabled = this.quality !== 'low';
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.aimer.onPowerUpdate = (info) => {
      this.ui.updateAimReadout(info);
    };
    this.aimer.onSelectPen = (pen) => {
      if (this.state !== 'AIMING' || !pen) return;
      if (pen.id === this.activePenId) return;
      const oldPen = this._getActivePen();
      const prevPower = oldPen?.powerState?.selected ?? null;
      if (oldPen) oldPen.powerState.selected = null;
      this.activePenId = pen.id;
      if (prevPower && pen.powerState.cooldowns[prevPower] === 0) {
        pen.powerState.selected = prevPower;
      }
      this.aimer.setArmedPower(pen.powerState.selected);
      this._refreshTurnUi();
    };
    this.aimer.onLaunch = ({ pen, dir, powerRatio, strikeWorld }) => {
      this.sound.unlock();
      this._executeLaunch(pen, dir, powerRatio, strikeWorld);
    };
  }

  _initPhysics() {
    this.world = new CANNON.World();
    this.world.gravity.set(0, -52, 0);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.solver.iterations = 14;
    this.world.solver.tolerance = 0.0005;

    this.deskPhysMat = new CANNON.Material('desk');
    this.floorPhysMat = new CANNON.Material('floor');
    this.penPhysMat = new CANNON.Material('pen');

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.deskPhysMat, this.penPhysMat, {
        friction: 0.0,
        restitution: 0.1,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 3,
      }),
    );

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.penPhysMat, this.penPhysMat, {
        friction: 0.18,
        restitution: 0.48,
        contactEquationStiffness: 1e7,
        contactEquationRelaxation: 2.5,
      }),
    );

    this.world.addContactMaterial(
      new CANNON.ContactMaterial(this.floorPhysMat, this.penPhysMat, {
        friction: 0.55,
        restitution: 0.14,
      }),
    );
  }

  async start() {
    const yieldFrame = () => new Promise((resolve) => setTimeout(resolve, 16));

    try {
      const { deskMaps, envMap, bgTex } = await loadEnvironmentAndDeskTextures(this.renderer);
      this.scene.environment = envMap;
      this.scene.environmentIntensity = 1.1;
      this.scene.background = bgTex;
      this.scene.backgroundBlurriness = 0.35;
      this.scene.backgroundIntensity = 0.62;

      this.arena = buildSchoolDeskArena(
        this.scene,
        this.world,
        deskMaps,
        this.deskPhysMat,
        this.floorPhysMat,
      );
    } catch {
      const fallbackTex = this._createFallbackWoodMaps();
      this.arena = buildSchoolDeskArena(
        this.scene,
        this.world,
        fallbackTex,
        this.deskPhysMat,
        this.floorPhysMat,
      );
    }

    await yieldFrame();

    // Initialize default 1v1 showcase pens for title view
    this._rebuildPens(this._buildLocalPenConfigs('2p', 1));
    this._resetPensForRound();

    await yieldFrame();
    if (typeof this.renderer.compileAsync === 'function') {
      await this.renderer.compileAsync(this.scene, this.camera);
    } else {
      this.renderer.compile(this.scene, this.camera);
    }
    await yieldFrame();

    this.composer.render();
    await yieldFrame();

    await this.progression.syncFromPatch();
    this.ui.syncProgressionUI?.(this.progression.getState());
    this.ui.syncOnlineUI?.(this.roomCtrl.getSummary());

    const launchRoom = await this.roomCtrl.getLaunchRoomCode();
    if (launchRoom) {
      this.ui.prefillInviteRoomCode?.(launchRoom);
    }

    this.state = 'TITLE';
    this.ui.hideLoading();
    this.ui.showTitleScreen();
    this.ui.syncSettingsUI(this.settings);
    this._applyQuality(this.quality);

    this._loop();
  }

  _createFallbackWoodMaps() {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#8b5a2b';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(60,34,12,0.18)' : 'rgba(190,140,88,0.12)';
      ctx.fillRect(0, i * 4.2, 256, 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return { map: tex, normalMap: null, roughnessMap: null, aoMap: null };
  }

  _buildLocalPenConfigs(mode, teamSize) {
    const configs = [];
    const diff = this.aiDifficulty ?? 'normal';
    const cpuLv =
      diff === 'easy'
        ? 0
        : diff === 'hard'
          ? Math.max(1, Math.min(4, Math.floor((this.progression.state.level + 1) / 2)))
          : Math.max(0, Math.min(3, Math.floor((this.progression.state.level - 1) / 2)));
    const cpuUpgrades = { powerLv: cpuLv, spinLv: cpuLv, specialLv: cpuLv };

    const ownedIds = this.progression.getOwnedPenIds();
    const equippedPenId = this.progression.state.equippedPenId;
    const otherOwned = ownedIds.filter((id) => id !== equippedPenId);

    for (const teamId of ['t1', 't2']) {
      for (let slotIndex = 0; slotIndex < teamSize; slotIndex++) {
        const isBlue = teamId === 't1';
        const isCpu = !isBlue && mode === 'cpu';
        const badgeLabel =
          teamSize === 1 ? (isBlue ? 'P1 BLUE' : 'P2 RED') : `${isBlue ? 'B' : 'R'}${slotIndex + 1}`;
        const ownerName = isBlue
          ? teamSize === 1
            ? 'Player 1'
            : `${this.progression.state.playerName} #${slotIndex + 1}`
          : isCpu
            ? teamSize === 1
              ? `Smart AI (${diff.toUpperCase()})`
              : `AI Red #${slotIndex + 1}`
            : teamSize === 1
              ? 'Player 2'
              : `Red #${slotIndex + 1}`;

        const penTypeId = isBlue
          ? slotIndex === 0 || otherOwned.length === 0
            ? equippedPenId
            : otherOwned[(slotIndex - 1) % otherOwned.length]
          : pickOpponentPenType(ownedIds, slotIndex + (this.opponentPoolOffset ?? 0)).id;

        const penType = getPenTypeById(penTypeId);
        // Strictly 1 ability per pen across all local, AI, and team modes
        const penAbility =
          isBlue && slotIndex === 0 && penType.id === 'classic_bic'
            ? this.progression.state.signaturePower
            : penType.abilityId ?? POWER_IDS[slotIndex % POWER_IDS.length];

        configs.push({
          id: `${teamId}_${slotIndex}`,
          teamId,
          slotIndex,
          badgeLabel,
          penTypeId,
          controlType: isCpu ? 'cpu' : 'human',
          ownerPeerId: 'local',
          ownerName,
          upgrades: isBlue ? { ...this.progression.state.upgrades } : isCpu ? cpuUpgrades : null,
          signaturePower: penAbility,
        });
      }
    }
    return configs;
  }

  _buildOnlinePenConfigs(teamSize, summary) {
    const configs = [];
    const teamPools = {
      t1: summary.t1Members ?? [],
      t2: summary.t2Members ?? [],
    };
    const ownedIds = this.progression.getOwnedPenIds();

    for (const teamId of ['t1', 't2']) {
      const members = teamPools[teamId];
      const captain = members[0] ?? null;
      const isBlue = teamId === 't1';

      for (let slotIndex = 0; slotIndex < teamSize; slotIndex++) {
        const member = members[slotIndex] ?? captain;
        const badgeLabel =
          teamSize === 1 ? (isBlue ? 'P1 BLUE' : 'P2 RED') : `${isBlue ? 'B' : 'R'}${slotIndex + 1}`;

        if (!member) {
          configs.push({
            id: `${teamId}_${slotIndex}`,
            teamId,
            slotIndex,
            badgeLabel,
            penTypeId: pickOpponentPenType(ownedIds, slotIndex + (isBlue ? 0 : 4)).id,
            controlType: 'cpu',
            ownerPeerId: null,
            ownerName: `AI ${isBlue ? 'Blue' : 'Red'} #${slotIndex + 1}`,
            upgrades: { powerLv: 1, spinLv: 1, specialLv: 1 },
            signaturePower: POWER_IDS[(slotIndex + (isBlue ? 0 : 2)) % POWER_IDS.length],
          });
        } else {
          configs.push({
            id: `${teamId}_${slotIndex}`,
            teamId,
            slotIndex,
            badgeLabel,
            penTypeId: member.equippedPenId ?? 'classic_bic',
            controlType: 'human',
            ownerPeerId: member.id,
            ownerName: teamSize === 1 ? member.name : `${member.name} (${badgeLabel})`,
            upgrades: { ...member.upgrades },
            signaturePower: member.signaturePower,
          });
        }
      }
    }
    return configs;
  }

  _rebuildPens(penConfigs) {
    this._clearClones();
    for (const oldPen of this.penList) {
      oldPen.dispose?.();
    }
    this.penList = [];
    this.penById = new Map();

    for (const cfg of penConfigs) {
      const palette = TEAM_PALETTES[cfg.teamId][cfg.slotIndex % 3];
      const pen = createPenEntity({
        id: cfg.id,
        teamId: cfg.teamId,
        slotIndex: cfg.slotIndex,
        name: cfg.ownerName,
        penTypeId: cfg.penTypeId ?? 'classic_bic',
        primaryColor: palette.primaryColor,
        primaryHex: palette.primaryHex,
        inkColor: palette.inkColor,
        gripColor: palette.gripColor,
        stripeHex: palette.stripeHex,
        badgeLabel: cfg.badgeLabel,
        world: this.world,
        scene: this.scene,
        penPhysicsMaterial: this.penPhysMat,
      });

      pen.badgeLabel = cfg.badgeLabel;
      pen.controlType = cfg.controlType;
      pen.ownerPeerId = cfg.ownerPeerId;
      pen.ownerName = cfg.ownerName;
      pen.upgrades = cfg.upgrades;
      pen.signaturePower = cfg.signaturePower;
      pen.powerState = createInitialPlayerPowerState();

      pen.body.addEventListener('collide', (e) => this._onPenCollide(pen, e));

      this.penList.push(pen);
      this.penById.set(pen.id, pen);
    }
  }

  _onPenCollide(pen, event) {
    if (this.state !== 'SIMULATING' && this.state !== 'ROUND_END') return;
    const contact = event.contact;
    const impactSpeed = Math.abs(contact.getImpactVelocityAlongNormal());
    if (impactSpeed < 1.35) return;

    const relVec = contact.bi === pen.body ? contact.ri : contact.rj;
    const worldContact = new THREE.Vector3(
      pen.body.position.x + relVec.x,
      pen.body.position.y + relVec.y,
      pen.body.position.z + relVec.z,
    );

    const otherBody = event.body;
    const otherPen = this.penList.find((p) => p.body === otherBody);

    if (otherPen) {
      // Handle once per clash pair (deterministic ID ordering)
      if (pen.id > otherPen.id) return;

      const penShielded =
        pen.powerState.shieldActiveForEnemyTurn && pen.teamId !== this.activeTeam;
      const otherShielded =
        otherPen.powerState.shieldActiveForEnemyTurn && otherPen.teamId !== this.activeTeam;

      if (penShielded || otherShielded) {
        this.sound.playShieldDeflect();
        this.particles.emitShieldDeflect(worldContact);
        if (this.mode === 'online' && this.roomCtrl.isHost()) {
          this.roomCtrl.sendGameEvent('clash', {
            pos: [worldContact.x, worldContact.y, worldContact.z],
            speed: impactSpeed,
            shielded: true,
          });
        }
      } else {
        this.sound.playPenClash(impactSpeed);
        this.particles.emitPenSparks(worldContact, Math.min(1.1, impactSpeed / 8.0));
        this.smallMagic?.notifyContact(pen, worldContact);
        this.smallMagic?.notifyContact(otherPen, worldContact);
        if (pen.teamId !== otherPen.teamId) {
          this._handleRemoteClashAward(pen, otherPen);
        }
        if (this.mode === 'online' && this.roomCtrl.isHost()) {
          this.roomCtrl.sendGameEvent('clash', {
            pos: [worldContact.x, worldContact.y, worldContact.z],
            speed: impactSpeed,
            shielded: false,
          });
        }
      }

      if (impactSpeed > 2.2) {
        this.shakeIntensity = Math.max(
          this.shakeIntensity,
          Math.min(0.1, impactSpeed * 0.009),
        );
      }
    } else {
      this.sound.playWoodImpact(impactSpeed);
      const now = performance.now();
      if (impactSpeed > 2.4 && pen.isOnDesk() && now - this.lastWoodSparkAt > 90) {
        this.lastWoodSparkAt = now;
        this.particles.emitWoodSparks(worldContact, Math.min(0.95, impactSpeed / 9.5));
      }
      if (impactSpeed > 4.2) {
        this.shakeIntensity = Math.max(
          this.shakeIntensity,
          Math.min(0.06, (impactSpeed - 3.0) * 0.006),
        );
      }
    }
  }

  _bindOnlineEvents() {
    this.roomCtrl.onStateChange = (summary) => {
      this.ui.syncOnlineUI?.(summary);
    };

    this.roomCtrl.onMatchStart = ({ targetScore, teamSize, penConfigs }) => {
      this._startOnlineGuestMatch({ targetScore, teamSize, penConfigs });
    };

    this.roomCtrl.onRemoteShot = (msg, from) => {
      if (this.mode !== 'online' || !this.roomCtrl.isHost()) return;
      if (this.state !== 'AIMING') return;

      const shotPen = this.penById.get(msg.penId);
      if (!shotPen || shotPen.eliminated || shotPen.teamId !== this.activeTeam) return;

      // Verify sender owns the pen or captains that team
      const senderId = from?.id;
      const teamOwners = this._getAlivePens(this.activeTeam).filter(
        (p) => p.ownerPeerId === senderId,
      );
      if (senderId && teamOwners.length > 0 && !teamOwners.includes(shotPen)) return;

      this.activePenId = shotPen.id;
      const pState = shotPen.powerState;
      const allowedSig = shotPen.signaturePower ?? null;
      if (msg.armedPower && msg.armedPower === allowedSig && pState.cooldowns[msg.armedPower] === 0) {
        pState.selected = msg.armedPower;
      } else {
        pState.selected = null;
      }

      const dir = new THREE.Vector3(msg.dir[0], 0, msg.dir[2]).normalize();
      const strikeWorld = new THREE.Vector3(
        msg.strikeWorld[0],
        msg.strikeWorld[1] ?? 0.22,
        msg.strikeWorld[2],
      );
      this.sound.unlock();
      this._executeLaunch(shotPen, dir, Number(msg.powerRatio) || 0.5, strikeWorld);
    };

    this.roomCtrl.onSnapshot = (snap) => {
      if (this.mode !== 'online' || this.roomCtrl.isHost()) return;
      this._applyHostSnapshot(snap);
    };

    this.roomCtrl.onGameEvent = (event, payload) => {
      if (this.mode !== 'online' || this.roomCtrl.isHost()) return;
      this._handleRemoteFxEvent(event, payload);
    };

    this.roomCtrl.onDisconnected = (reason) => {
      this.ui.syncOnlineUI?.(this.roomCtrl.getSummary());
      if (this.mode === 'online' && this.state !== 'TITLE') {
        this.ui.showRoundToast(`ONLINE ENDED · ${String(reason).toUpperCase()}`);
        setTimeout(() => {
          if (this.mode === 'online' && this.state !== 'TITLE') {
            this.returnToTitle();
          }
        }, 1600);
      }
    };
  }

  _handleRemoteClashAward(penA, penB) {
    if (this.hitXpAwardedThisTurn) return;
    if (this.mode === 'online') {
      const shooterHit =
        penA.teamId === this.activeTeam &&
        penB.teamId !== this.activeTeam &&
        penA.ownerPeerId === this.myPeerId;
      const reverseHit =
        penB.teamId === this.activeTeam &&
        penA.teamId !== this.activeTeam &&
        penB.ownerPeerId === this.myPeerId;
      if (shooterHit || reverseHit) {
        this.hitXpAwardedThisTurn = true;
        this._awardProgressXp(25);
      }
    } else if (this.activeTeam === 't1') {
      const t1Involved = penA.teamId === 't1' || penB.teamId === 't1';
      const t2Involved = penA.teamId === 't2' || penB.teamId === 't2';
      if (t1Involved && t2Involved) {
        this.hitXpAwardedThisTurn = true;
        this._awardProgressXp(25);
      }
    }
  }

  _bindWindowEvents() {
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      this.composer.setSize(window.innerWidth, window.innerHeight);
      this.bloomPass.resolution.set(window.innerWidth, window.innerHeight);
    });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'Escape') {
        if (this.state === 'PAUSED') {
          this.resumeGame();
        } else if (this.state !== 'TITLE' && this.state !== 'LOADING' && this.state !== 'MATCH_END') {
          this.pauseGame();
        }
      } else if (e.key === 'c' || e.key === 'C') {
        if (this.state !== 'TITLE' && this.state !== 'LOADING') {
          this.toggleCameraMode();
        }
      } else if (e.key === 'm' || e.key === 'M') {
        this.toggleMute();
      }
    });

    window.addEventListener('blur', () => {
      if (
        this.mode !== 'online' &&
        (this.state === 'AIMING' ||
          this.state === 'CPU_THINKING' ||
          this.state === 'SIMULATING')
      ) {
        this.pauseGame();
      }
    });

    if (window.patch?.addEventListener) {
      window.patch.addEventListener('qualitychange', (e) => {
        this._applyQuality(e.detail?.quality ?? window.patch.quality ?? 'high');
      });
    }
  }

  _applyQuality(level) {
    this.quality = level;
    if (level === 'low') {
      this.lights.keyLight.castShadow = false;
      this.bloomPass.enabled = false;
      const dpr = Math.min(window.devicePixelRatio || 1, 1);
      this.renderer.setPixelRatio(dpr);
      this.composer.setPixelRatio(dpr);
    } else if (level === 'medium') {
      this.lights.keyLight.castShadow = true;
      this.bloomPass.enabled = true;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.25);
      this.renderer.setPixelRatio(dpr);
      this.composer.setPixelRatio(dpr);
    } else {
      this.lights.keyLight.castShadow = true;
      this.bloomPass.enabled = true;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.renderer.setPixelRatio(dpr);
      this.composer.setPixelRatio(dpr);
    }
  }

  _getAlivePens(teamId = null) {
    return this.penList.filter((p) => !p.eliminated && (teamId === null || p.teamId === teamId));
  }

  _getActivePen() {
    return this.penById.get(this.activePenId) ?? this._getAlivePens(this.activeTeam)[0] ?? null;
  }

  _getCameraPreset(presetKey) {
    const base = CAMERA_PRESETS[presetKey] ?? CAMERA_PRESETS.angled;
    if (this.mode === 'online' && this.localTeamId === 't2') {
      return {
        pos: new THREE.Vector3(base.pos.x, base.pos.y, -base.pos.z),
        target: new THREE.Vector3(base.target.x, base.target.y, -base.target.z),
      };
    }
    return {
      pos: base.pos.clone(),
      target: base.target.clone(),
    };
  }

  _getMatchUiMeta() {
    const aliveT1 = this._getAlivePens('t1').length;
    const aliveT2 = this._getAlivePens('t2').length;
    const diffTag = this.aiDifficulty ? this.aiDifficulty.toUpperCase() : 'NORMAL';

    let t1Label = this.teamSize === 1 ? 'P1 BLUE' : `BLUE TEAM (${aliveT1}/${this.teamSize})`;
    let t2Label =
      this.teamSize === 1
        ? this.mode === 'cpu'
          ? `AI (${diffTag})`
          : 'P2 RED'
        : `${this.mode === 'cpu' ? `AI (${diffTag})` : 'RED TEAM'} (${aliveT2}/${this.teamSize})`;

    if (this.mode === 'online' && this.onlineMatchMeta) {
      t1Label =
        this.teamSize === 1
          ? this.onlineMatchMeta.t1Name
          : `${this.onlineMatchMeta.t1Name} (${aliveT1}/${this.teamSize})`;
      t2Label =
        this.teamSize === 1
          ? this.onlineMatchMeta.t2Name
          : `${this.onlineMatchMeta.t2Name} (${aliveT2}/${this.teamSize})`;
    }

    const activePen = this._getActivePen();

    return {
      isOnline: this.mode === 'online',
      teamSize: this.teamSize,
      aliveT1,
      aliveT2,
      t1Label,
      t2Label,
      localTeamId: this.localTeamId,
      myPeerId: this.myPeerId,
      activePenName: activePen?.ownerName ?? '',
      activeBadge: activePen?.badgeLabel ?? '',
      activePenTypeName: activePen?.penType?.name ?? 'Classic Crystal',
      sigPower: activePen?.signaturePower ?? null,
      aiDifficulty: this.aiDifficulty,
      turnTimeLeft: Math.ceil(this.turnTimeLeft),
    };
  }

  _awardProgressXp(amount) {
    const res = this.progression.awardXp(amount);
    this.ui.syncProgressionUI?.(this.progression.getState());
    if (res.leveledUp) {
      this.sound.playKnockout(true);
      this.ui.showLevelUpToast?.(res.newLevel, res.availablePoints);
    }
    return res;
  }

  setAiDifficulty(difficulty) {
    if (['easy', 'normal', 'hard'].includes(difficulty)) {
      this.aiDifficulty = difficulty;
    }
  }

  startNewMatch({ mode, teamSize = 1, targetScore = 3, aiDifficulty = null }) {
    this.sound.unlock();
    this.sound.playUiClick();

    this.mode = mode;
    if (aiDifficulty) {
      this.setAiDifficulty(aiDifficulty);
    }
    this.opponentPoolOffset = (this.opponentPoolOffset ?? 0) + 1;
    this.teamSize = [1, 2, 3].includes(Number(teamSize)) ? Number(teamSize) : 1;
    this.targetScore = targetScore;
    this.scores = { t1: 0, t2: 0 };
    this.roundNumber = 1;
    this.activeTeam = 't1';
    this.teamCursors = { t1: 0, t2: 0 };
    this.localTeamId = 't1';
    this.myPeerId = 'local';
    this.onlineMatchMeta = null;
    this.remoteTargets = null;
    this.activeShotPower = null;
    this.shockwavePending = false;
    this.shockwaveShooterPenId = null;

    this._rebuildPens(this._buildLocalPenConfigs(this.mode, this.teamSize));
    this._resetPensForRound();

    const preset = this._getCameraPreset(this.settings.cameraMode);
    this.cameraLerp = null;
    this.camera.position.copy(preset.pos);
    this.controls.target.copy(preset.target);
    this.controls.update();

    this.ui.hideAllModals();
    this.ui.showHUD();
    this._updateScoreboardAndShields();
    this.ui.syncProgressionUI?.(this.progression.getState());
    this._beginTurn();
  }

  startOnlineMatchAsHost(targetScore = 3, teamSizeOverride = null) {
    if (!this.roomCtrl.isInRoom() || !this.roomCtrl.isHost()) return false;
    const summary = this.roomCtrl.getSummary();
    if (!summary.readyToStart) return false;

    const teamSize = teamSizeOverride ?? summary.teamSize ?? 1;
    const penConfigs = this._buildOnlinePenConfigs(teamSize, summary);

    this.roomCtrl.sendMatchStart({
      targetScore,
      teamSize,
      penConfigs,
    });
    this._launchOnlineMatch({
      targetScore,
      teamSize,
      penConfigs,
    });
    return true;
  }

  _startOnlineGuestMatch({ targetScore, teamSize, penConfigs }) {
    this._launchOnlineMatch({
      targetScore: Number(targetScore) || 3,
      teamSize: Number(teamSize) || 1,
      penConfigs,
    });
  }

  _launchOnlineMatch({ targetScore, teamSize, penConfigs }) {
    this.sound.unlock();
    this.sound.playUiClick();

    this.mode = 'online';
    this.teamSize = [1, 2, 3].includes(Number(teamSize)) ? Number(teamSize) : 1;
    this.targetScore = targetScore;
    this.scores = { t1: 0, t2: 0 };
    this.roundNumber = 1;
    this.activeTeam = 't1';
    this.teamCursors = { t1: 0, t2: 0 };

    const myId = this.roomCtrl.getMyId();
    this.myPeerId = myId;
    const mySummaryTeam = this.roomCtrl.getSummary().myTeam ?? 't1';
    const myAssignedPen = penConfigs.find((c) => c.ownerPeerId === myId);
    this.localTeamId = myAssignedPen?.teamId ?? mySummaryTeam;

    const t1Humans = penConfigs.filter((c) => c.teamId === 't1' && c.controlType === 'human');
    const t2Humans = penConfigs.filter((c) => c.teamId === 't2' && c.controlType === 'human');
    this.onlineMatchMeta = {
      t1Name: t1Humans[0]?.ownerName?.split(' (')[0] ?? 'Blue Team',
      t2Name: t2Humans[0]?.ownerName?.split(' (')[0] ?? 'AI Red Team',
    };

    this.onlineSnapshotSeq = 0;
    this.remoteTargets = null;
    this.activeShotPower = null;
    this.shockwavePending = false;
    this.shockwaveShooterPenId = null;

    this._rebuildPens(penConfigs);
    this._resetPensForRound();

    const preset = this._getCameraPreset(this.settings.cameraMode);
    this.cameraLerp = null;
    this.camera.position.copy(preset.pos);
    this.controls.target.copy(preset.target);
    this.controls.update();

    this.ui.hideAllModals();
    this.ui.showHUD();
    this._updateScoreboardAndShields();
    this.ui.syncProgressionUI?.(this.progression.getState());
    this._beginTurn();
    if (this.roomCtrl.isHost()) {
      this._sendHostSnapshot(true);
    }
  }

  restartMatch() {
    if (this.mode === 'online') {
      if (this.roomCtrl.isHost()) {
        this.startOnlineMatchAsHost(this.targetScore, this.teamSize);
      }
      return;
    }
    this.startNewMatch({
      mode: this.mode,
      teamSize: this.teamSize,
      targetScore: this.targetScore,
    });
  }

  returnToTitle() {
    this.sound.playUiClick();
    if (this.mode === 'online') {
      void this.roomCtrl.leaveRoom();
    }
    this.mode = '2p';
    this.teamSize = 1;
    this.localTeamId = 't1';
    this.myPeerId = 'local';
    this.onlineMatchMeta = null;
    this.remoteTargets = null;
    this.aimer.setEnabled(null);
    this.aimer.hidePreview();
    this.state = 'TITLE';

    this._rebuildPens(this._buildLocalPenConfigs('2p', 1));
    this._resetPensForRound();
    this.ui.hideHUD();
    this.ui.hideAllModals();
    this.ui.showTitleScreen();
    this.ui.syncProgressionUI?.(this.progression.getState());
  }

  pauseGame() {
    if (this.state === 'PAUSED' || this.state === 'TITLE' || this.state === 'LOADING') return;
    this.stateBeforePause = this.state;
    this.state = 'PAUSED';
    this.aimer.setEnabled(null);
    this.ui.hideAnimeCutin?.();
    this.ui.showPauseMenu();
  }

  resumeGame() {
    if (this.state !== 'PAUSED') return;
    this.sound.unlock();
    this.sound.playUiClick();
    this.state = this.stateBeforePause;
    this.ui.hidePauseMenu();
    if (this.state === 'AIMING') {
      this._enableAimerForTurn();
    }
  }

  toggleCameraMode() {
    this.sound.playUiClick();
    this.settings.cameraMode = this.settings.cameraMode === 'angled' ? 'top' : 'angled';
    this._saveSettings();
    this.ui.syncSettingsUI(this.settings);
    this._animateCameraToPreset(this.settings.cameraMode);
  }

  setCameraMode(mode) {
    if (mode !== 'angled' && mode !== 'top') return;
    this.settings.cameraMode = mode;
    this._saveSettings();
    this.ui.syncSettingsUI(this.settings);
    this._animateCameraToPreset(mode);
  }

  setVolume(vol) {
    this.settings.volume = vol;
    if (vol > 0 && this.settings.muted) {
      this.settings.muted = false;
    }
    this.sound.setSettings(this.settings);
    this._saveSettings();
    this.ui.syncSettingsUI(this.settings);
  }

  toggleMute() {
    this.settings.muted = !this.settings.muted;
    this.sound.setSettings(this.settings);
    this._saveSettings();
    this.ui.syncSettingsUI(this.settings);
  }

  _animateCameraToPreset(presetKey, speedMult = 1.0) {
    const p = this._getCameraPreset(presetKey);
    this.cameraLerp = {
      startPos: this.camera.position.clone(),
      endPos: p.pos,
      startTarget: this.controls.target.clone(),
      endTarget: p.target,
      t: 0,
      speed: 3.4 * speedMult,
    };
  }

  _startCinematicCutin(powerId, pen, dir, windupDur = 1.05) {
    if (!pen) return;
    this.ui.showAnimeCutin?.(powerId, pen.teamId, windupDur * 1000);

    const penPos = new THREE.Vector3(pen.body.position.x, pen.body.position.y, pen.body.position.z);
    const d = dir.clone().setY(0);
    if (d.lengthSq() < 1e-4) d.set(0, 0, pen.teamId === 't1' ? -1 : 1);
    else d.normalize();

    const sideSign = penPos.x >= 0 ? -1 : 1;
    const perp = new THREE.Vector3(-d.z * sideSign, 0, d.x * sideSign);

    const heroTarget = penPos.clone().add(new THREE.Vector3(0, 0.88, 0));
    const heroPos = penPos
      .clone()
      .addScaledVector(d, 4.1)
      .addScaledVector(perp, 4.9)
      .add(new THREE.Vector3(0, 1.18, 0));
    heroPos.x = THREE.MathUtils.clamp(heroPos.x, -30, 30);
    heroPos.z = THREE.MathUtils.clamp(heroPos.z, -44, 44);

    this.cameraLerp = null;
    this.controls.enabled = false;
    this.cinematicCam = {
      elapsed: 0,
      dur: Math.max(0.5, windupDur),
      startPos: this.camera.position.clone(),
      startTarget: this.controls.target.clone(),
      endPos: heroPos,
      endTarget: heroTarget,
      perp,
    };
  }

  _endCinematicCutin() {
    this.ui.hideAnimeCutin?.();
    if (!this.cinematicCam) return;
    this.cinematicCam = null;
    this.controls.enabled = true;
    this._animateCameraToPreset(this.settings.cameraMode, 2.2);
  }

  _clearClones() {
    for (const c of this.activeClones) {
      if (!c.disposed && c.isOnDesk?.()) {
        this.particles.emitCloneInkSplatter(c.body.position);
      }
      c.disposed = true;
      c.dispose();
    }
    this.activeClones = [];
  }

  _resetPensForRound() {
    this.smallMagic?.cancel();
    this.cinematicCam = null;
    this.controls.enabled = true;
    this.ui.hideAnimeCutin?.();
    this._clearClones();
    const formationSet = TEAM_FORMATIONS[this.teamSize] ?? TEAM_FORMATIONS[1];

    for (const pen of this.penList) {
      const slotPos = formationSet[pen.teamId]?.[pen.slotIndex] ?? formationSet[pen.teamId][0];
      pen.reset(slotPos.x, slotPos.z, slotPos.yaw);
      pen.powerState.selected = null;
      pen.powerState.shieldActiveForEnemyTurn = false;
    }

    this.activeShotPower = null;
    this.shockwavePending = false;
    this.shockwaveShooterPenId = null;
    this.shockwaveGraceTimer = 0;
    this.hitXpAwardedThisTurn = false;
    this.firstFallenTeam = null;
    this.simElapsed = 0;
    this.settleTimer = 0;
    this.remoteTargets = null;

    const firstAlive = this._getAlivePens(this.activeTeam)[0];
    this.activePenId = firstAlive?.id ?? this.penList[0]?.id ?? 't1_0';
    this._updateScoreboardAndShields();
  }

  _pickNextAlivePen(teamId) {
    const teamPens = this.penList.filter((p) => p.teamId === teamId);
    if (teamPens.length === 0) return null;
    const cursor = this.teamCursors[teamId] % teamPens.length;
    for (let offset = 0; offset < teamPens.length; offset++) {
      const idx = (cursor + offset) % teamPens.length;
      if (!teamPens[idx].eliminated) {
        this.teamCursors[teamId] = (idx + 1) % teamPens.length;
        return teamPens[idx];
      }
    }
    return null;
  }

  _getControllablePensForTurn() {
    const activePen = this._getActivePen();
    if (!activePen || activePen.controlType === 'cpu') return [];
    const aliveOnTeam = this._getAlivePens(this.activeTeam);
    if (this.mode !== 'online') {
      return aliveOnTeam.filter((p) => p.controlType === 'human');
    }
    if (activePen.ownerPeerId !== this.myPeerId) return [];
    const ownedAlive = aliveOnTeam.filter((p) => p.ownerPeerId === this.myPeerId);
    return ownedAlive.length > 0 ? ownedAlive : [activePen];
  }

  _enableAimerForTurn() {
    const activePen = this._getActivePen();
    const controllable = this._getControllablePensForTurn();
    if (controllable.length > 0 && activePen) {
      this.aimer.setEnabled(controllable, activePen);
    } else {
      this.aimer.setEnabled(null);
    }
  }

  _canLocalTogglePower() {
    if (this.state !== 'AIMING') return false;
    const activePen = this._getActivePen();
    if (!activePen || activePen.eliminated || activePen.controlType === 'cpu') return false;
    if (this.mode === 'online' && activePen.ownerPeerId !== this.myPeerId) return false;
    return true;
  }

  togglePowerSelection(powerId) {
    if (!this._canLocalTogglePower()) return;
    if (!POWERS[powerId]) return;

    const activePen = this._getActivePen();
    const pState = activePen.powerState;
    if (pState.cooldowns[powerId] > 0) return;

    this.sound.unlock();
    pState.selected = pState.selected === powerId ? null : powerId;
    if (pState.selected) {
      this.sound.playPowerArm(pState.selected);
    } else {
      this.sound.playUiClick();
    }

    this.aimer.setArmedPower(pState.selected);
    this._refreshTurnUi();
  }

  _executeLaunch(pen, dir, powerRatio, strikeWorld) {
    const pState = pen.powerState;
    const armed = pState.selected;

    // Non-host online clients send their shot intent to Host
    if (this.mode === 'online' && !this.roomCtrl.isHost()) {
      if (pen.teamId !== this.activeTeam || pen.ownerPeerId !== this.myPeerId) return;
      pState.selected = null;
      this.aimer.setArmedPower(null);
      this.aimer.setEnabled(null);
      this.aimer.hidePreview();
      this.sound.playFlick(powerRatio, armed);
      this.ui.setSimulatingStatus(this.activeTeam, armed, this._getMatchUiMeta());
      this.roomCtrl.sendShot({
        penId: pen.id,
        dir: [dir.x, dir.y, dir.z],
        powerRatio,
        strikeWorld: [strikeWorld.x, strikeWorld.y, strikeWorld.z],
        armedPower: armed,
      });
      this.state = 'SIMULATING';
      return;
    }

    pState.selected = null;
    this.activePenId = pen.id;
    this.activeShotPower = armed;
    this.shockwavePending = false;
    this.shockwaveShooterPenId = null;
    this.hitXpAwardedThisTurn = false;

    const bonuses = getUpgradeBonuses(pen.upgrades);
    const forceMultiplier = bonuses.forceMult;
    const spinMultiplier = bonuses.spinMult;

    this.aimer.setArmedPower(null);

    if (armed && SPECIAL_PHASE_SPECS[armed]) {
      pState.cooldowns[armed] = getEffectiveCooldown(armed, bonuses.specialLv);
      if (armed === 'shockwave') {
        this.shockwavePending = true;
        this.shockwaveShooterPenId = pen.id;
      } else if (armed === 'shield') {
        pState.shieldActiveForEnemyTurn = true;
      }

      this.smallMagic.startSequence({
        powerId: armed,
        pen,
        dir,
        powerRatio,
        strikeWorld,
        bonuses,
        forceMultiplier,
        spinMultiplier,
      });

      this.sound.playPowerArm(armed);
      if (this.mode === 'online' && this.roomCtrl.isHost()) {
        this.roomCtrl.sendGameEvent('launch', {
          ownerPeerId: pen.ownerPeerId,
          penId: pen.id,
          teamId: pen.teamId,
          dir: [dir.x, dir.y, dir.z],
          powerRatio,
          armedPower: armed,
        });
      }
      this._enterSimulationState(armed);
      return;
    }

    this.aimer.applySlingshotImpulse(
      pen,
      dir,
      powerRatio,
      strikeWorld,
      forceMultiplier,
      spinMultiplier,
    );
    this.sound.playFlick(powerRatio, armed);

    if (this.mode === 'online' && this.roomCtrl.isHost()) {
      this.roomCtrl.sendGameEvent('launch', {
        ownerPeerId: pen.ownerPeerId,
        powerRatio,
        armedPower: armed,
      });
    }
    this._enterSimulationState(armed);
  }

  _executeSpecialActivePhase(seq) {
    const { powerId, spec, pen, dir, powerRatio, strikeWorld, bonuses, forceMultiplier, spinMultiplier } = seq;
    this.simElapsed = 0;
    let activeForce = forceMultiplier * spec.forceMult;
    let adjustedStrike = strikeWorld.clone();

    if (powerId === 'strength') {
      pen.setMassMultiplier(spec.massMult + bonuses.specialLv * 0.06);
      this.shakeIntensity = Math.min(0.15, Math.max(this.shakeIntensity, 0.08));
    } else if (powerId === 'clone') {
      adjustedStrike = this._executeTeleportClone(pen, dir, powerRatio, strikeWorld, bonuses);
    } else if (powerId === 'lightning') {
      activeForce *= 1 + bonuses.specialLv * 0.03;
    }

    this.aimer.applySlingshotImpulse(
      pen,
      dir,
      powerRatio,
      adjustedStrike,
      activeForce,
      spinMultiplier,
    );
    this.sound.playFlick(powerRatio, powerId);
  }

  _executeTeleportClone(pen, dir, powerRatio, strikeWorld, bonuses) {
    const origX = pen.body.position.x;
    const origZ = pen.body.position.z;
    const otherTeam = pen.teamId === 't1' ? 't2' : 't1';
    const enemies = this._getAlivePens(otherTeam);

    let blinkDist = 3.8 + bonuses.specialLv * 0.25;
    for (const enemy of enemies) {
      const dx = enemy.body.position.x - origX;
      const dz = enemy.body.position.z - origZ;
      const proj = dx * dir.x + dz * dir.z;
      const perp = Math.abs(dx * -dir.z + dz * dir.x);
      if (proj > 0 && perp < 3.0 && blinkDist > proj - 2.2) {
        blinkDist = Math.max(1.5, proj - 2.2);
      }
    }

    const maxSafeX = DESK_WIDTH / 2 - 3.6;
    const maxSafeZ = DESK_DEPTH / 2 - 4.2;
    const blinkX = THREE.MathUtils.clamp(origX + dir.x * blinkDist, -maxSafeX, maxSafeX);
    const blinkZ = THREE.MathUtils.clamp(origZ + dir.z * blinkDist, -maxSafeZ, maxSafeZ);

    this.particles.emitTeleportPortal(pen.body.position, 0x38bdf8);
    pen.body.position.set(blinkX, Math.max(PEN_RADIUS + 0.03, pen.body.position.y), blinkZ);
    pen.body.wakeUp();
    this.particles.emitTeleportPortal(pen.body.position, 0x7dd3fc);
    this.shakeIntensity = Math.min(0.12, Math.max(this.shakeIntensity, 0.06));

    const adjustedStrike = new THREE.Vector3(
      strikeWorld.x + (blinkX - origX),
      strikeWorld.y,
      strikeWorld.z + (blinkZ - origZ),
    );

    const perpX = -dir.z;
    const perpZ = dir.x;
    const flankDist = 2.6;
    const aimYaw = Math.atan2(dir.x, dir.z);

    this._clearClones();

    // Attack 3 (Small Magic 50% scale): Spawn only 1 faint translucent blue clone alongside main pen
    const cx = THREE.MathUtils.clamp(blinkX + perpX * flankDist, -maxSafeX, maxSafeX);
    const cz = THREE.MathUtils.clamp(blinkZ + perpZ * flankDist, -maxSafeZ, maxSafeZ);

    const clone = createClonePenEntity({
      ownerId: pen.teamId,
      index: 0,
      primaryColor: 0x38bdf8,
      world: this.world,
      scene: this.scene,
      penPhysicsMaterial: this.penPhysMat,
      x: cx,
      z: cz,
      yawRad: aimYaw + 0.14,
      massScale: 0.45 + bonuses.specialLv * 0.03,
    });

    clone.body.addEventListener('collide', (e) => {
      if (this.state !== 'SIMULATING' && this.state !== 'ROUND_END') return;
      const speed = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (speed < 1.35) return;
      const hitEnemy = enemies.find((en) => en.body === e.body);
      if (hitEnemy) {
        if (hitEnemy.powerState.shieldActiveForEnemyTurn) {
          this.sound.playShieldDeflect();
          this.particles.emitShieldDeflect(clone.body.position);
        } else {
          this.sound.playPenClash(speed);
          this.particles.emitCloneInkSplatter(clone.body.position);
          this._handleRemoteClashAward(pen, hitEnemy);
        }
        this.shakeIntensity = Math.min(0.1, Math.max(this.shakeIntensity, speed * 0.008));
        clone.hitTimer = 0.08;
      }
    });

    const convergeAngle = -0.09;
    const cosA = Math.cos(convergeAngle);
    const sinA = Math.sin(convergeAngle);
    const cloneDirX = dir.x * cosA - dir.z * sinA;
    const cloneDirZ = dir.x * sinA + dir.z * cosA;
    const cloneSpeed = (7.2 + powerRatio * 6.8) * (0.9 + bonuses.specialLv * 0.04);

    clone.body.velocity.set(cloneDirX * cloneSpeed, 0, cloneDirZ * cloneSpeed);
    clone.body.angularVelocity.set(0, -(2.4 + powerRatio * 2.2), 0);

    this.particles.emitTeleportPortal(clone.body.position, 0x38bdf8);
    this.activeClones.push(clone);

    if (this.mode === 'online' && this.roomCtrl.isHost()) {
      this.roomCtrl.sendGameEvent('teleport', {
        from: [origX, PEN_RADIUS + 0.03, origZ],
        to: [blinkX, PEN_RADIUS + 0.03, blinkZ],
        color: 0x38bdf8,
      });
    }

    return adjustedStrike;
  }

  _triggerShockwaveFrom(shooterPen) {
    const pos = shooterPen.body.position;
    const bonuses = getUpgradeBonuses(shooterPen.upgrades);
    this.particles.emitShockwavePulse(pos);
    this.sound.playShockwavePulse();
    this.shakeIntensity = Math.min(0.12, Math.max(this.shakeIntensity, 0.1));
    this.shockwaveGraceTimer = 0.35;

    if (this.mode === 'online' && this.roomCtrl.isHost()) {
      this.roomCtrl.sendGameEvent('shockwave', { pos: [pos.x, pos.y, pos.z] });
    }

    const otherTeam = shooterPen.teamId === 't1' ? 't2' : 't1';
    const enemies = this._getAlivePens(otherTeam);
    // Attack 5 (50% scale): Visual & physics impact radius cut in half
    const maxRadius = 10.0 * (0.96 + 0.04 * bonuses.specialLv);

    for (const enemyPen of enemies) {
      if (!enemyPen.isOnDesk()) continue;
      const dx = enemyPen.body.position.x - pos.x;
      const dz = enemyPen.body.position.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxRadius) continue;

      if (enemyPen.powerState.shieldActiveForEnemyTurn) {
        this.sound.playShieldDeflect();
        this.particles.emitShieldDeflect(enemyPen.body.position);
        continue;
      }

      const verticalSign = Math.abs(dz) > 0.2 ? Math.sign(dz) : shooterPen.teamId === 't1' ? -1 : 1;
      let pushX = dist > 0.01 ? dx / dist : 0;
      let pushZ = dist > 0.01 ? (dz / dist) * 1.35 + verticalSign * 0.25 : verticalSign;
      const pLen = Math.hypot(pushX, pushZ) || 1;
      pushX /= pLen;
      pushZ /= pLen;

      const falloff = 1 - dist / maxRadius;
      const knockSpeed = (4.8 + 5.8 * falloff) * bonuses.specialMult;
      const knockImpulse = knockSpeed * enemyPen.body.mass;

      enemyPen.body.wakeUp();
      enemyPen.body.applyImpulse(
        new CANNON.Vec3(pushX * knockImpulse, 2.6 * falloff * enemyPen.body.mass, pushZ * knockImpulse),
        new CANNON.Vec3(pushX * 0.65, 0, pushZ * 0.65),
      );
    }
  }

  _updateScoreboardAndShields() {
    this.ui.updateScoreboard(
      this.scores,
      this.targetScore,
      this.roundNumber,
      this.mode,
      this._getMatchUiMeta(),
    );
    const t1Shielded = this._getAlivePens('t1').some((p) => p.powerState.shieldActiveForEnemyTurn);
    const t2Shielded = this._getAlivePens('t2').some((p) => p.powerState.shieldActiveForEnemyTurn);
    this.ui.updateShieldTags(
      t1Shielded && this.activeTeam === 't2',
      t2Shielded && this.activeTeam === 't1',
    );
  }

  _refreshTurnUi() {
    const activePen = this._getActivePen();
    if (!activePen) return;
    const isCpuTurn = activePen.controlType === 'cpu';
    const isMyTurn = !isCpuTurn && (this.mode !== 'online' || activePen.ownerPeerId === this.myPeerId);
    const uiMeta = this._getMatchUiMeta();

    this.ui.updateTurnBanner(this.activeTeam, isCpuTurn, activePen.powerState.selected, uiMeta);
    this.ui.updatePowerDock(this.activeTeam, isCpuTurn, isMyTurn, activePen.powerState, uiMeta);
    this._updateScoreboardAndShields();
  }

  _beginTurn() {
    const nextPen = this._pickNextAlivePen(this.activeTeam);
    if (!nextPen) return;
    this.activePenId = nextPen.id;

    // Tick cooldowns for all living pens on the active team
    for (const pen of this._getAlivePens(this.activeTeam)) {
      tickPlayerCooldowns(pen.powerState);
    }

    this.aimer.setArmedPower(nextPen.powerState.selected);
    this._refreshTurnUi();

    this.turnTimeLeft = TURN_TIMER_SECONDS;
    this.lastTurnTickWhole = TURN_TIMER_SECONDS;
    this.turnTimerHostSnapAccum = 0;

    if (nextPen.controlType === 'cpu') {
      this.state = 'CPU_THINKING';
      this.aimer.setEnabled(null);
      this.cpuTimer = 0;
      const otherTeam = this.activeTeam === 't1' ? 't2' : 't1';
      this.cpuShotPlan = computeCpuShot(
        nextPen,
        this._getAlivePens(otherTeam),
        nextPen.powerState,
        this._getAlivePens(this.activeTeam),
        this.aiDifficulty,
      );
      if (this.cpuShotPlan.chosenPower) {
        nextPen.powerState.selected = this.cpuShotPlan.chosenPower;
        this.aimer.setArmedPower(nextPen.powerState.selected);
        this._refreshTurnUi();
      }
    } else if (this.mode === 'online' && nextPen.ownerPeerId !== this.myPeerId) {
      this.state = 'AIMING';
      this.aimer.setEnabled(null);
    } else {
      this.state = 'AIMING';
      this._enableAimerForTurn();
    }
    this.ui.updateTurnTimer?.(this.turnTimeLeft, this.activeTeam, this.state);
  }

  _enterSimulationState(activePowerId = null) {
    this.state = 'SIMULATING';
    this.aimer.setEnabled(null);
    this.aimer.hidePreview();
    this.simElapsed = 0;
    this.settleTimer = 0;
    this.firstFallenTeam = null;
    this.onlineSnapshotAccum = 0;

    const activePen = this._getActivePen();
    const isCpu = activePen?.controlType === 'cpu';
    const uiMeta = this._getMatchUiMeta();
    this.ui.updateTurnTimer?.(this.turnTimeLeft, this.activeTeam, this.state);
    this.ui.setSimulatingStatus(this.activeTeam, activePowerId, uiMeta);
    if (activePen) {
      this.ui.updatePowerDock(this.activeTeam, isCpu, false, activePen.powerState, uiMeta);
    }
  }

  _switchTurn() {
    this._clearClones();
    const prevTeam = this.activeTeam;
    const nextTeam = prevTeam === 't1' ? 't2' : 't1';

    // Reset temporary offensive mass multipliers & shot power state
    for (const pen of this.penList) {
      if (!pen.eliminated) {
        pen.setMassMultiplier(1.0);
      }
    }
    this.activeShotPower = null;
    this.shockwavePending = false;
    this.shockwaveShooterPenId = null;

    // Expire defender shields that protected nextTeam during prevTeam's shot
    for (const pen of this.penList) {
      if (pen.teamId === nextTeam) {
        pen.powerState.shieldActiveForEnemyTurn = false;
        pen.setAnchored(false);
      }
    }

    // Engage newly activated shields on prevTeam for nextTeam's upcoming turn
    for (const pen of this.penList) {
      if (pen.teamId === prevTeam) {
        if (!pen.eliminated && pen.powerState.shieldActiveForEnemyTurn && pen.isOnDesk()) {
          pen.setAnchored(true);
        } else {
          pen.powerState.shieldActiveForEnemyTurn = false;
          pen.setAnchored(false);
        }
      }
    }

    this.activeTeam = nextTeam;
    this._beginTurn();
    if (this.mode === 'online' && this.roomCtrl.isHost()) {
      this._sendHostSnapshot(true);
    }
  }

  _handleRoundResolution(winnerTeamId, reasonText) {
    this.smallMagic?.cancel();
    this._clearClones();
    this.state = 'ROUND_END';
    this.roundEndTimer = 0;

    if (winnerTeamId === 't1' || winnerTeamId === 't2') {
      this.scores[winnerTeamId] += 1;
      const isHumanWin =
        this.mode === '2p' ||
        (this.mode === 'cpu' && winnerTeamId === 't1') ||
        (this.mode === 'online' && winnerTeamId === this.localTeamId);
      this.sound.playKnockout(isHumanWin);

      if (this.mode === 'cpu') {
        this._awardProgressXp(winnerTeamId === 't1' ? 65 : 20);
      } else if (this.mode === '2p') {
        this._awardProgressXp(50);
      } else if (this.mode === 'online') {
        this._awardProgressXp(winnerTeamId === this.localTeamId ? 75 : 25);
      }
    } else {
      this.sound.playKnockout(false);
    }

    const uiMeta = this._getMatchUiMeta();
    this.ui.updateScoreboard(this.scores, this.targetScore, this.roundNumber, this.mode, uiMeta);

    const isMatchOver = Boolean(winnerTeamId && this.scores[winnerTeamId] >= this.targetScore);
    if (this.mode === 'online' && this.roomCtrl.isHost()) {
      this.roomCtrl.sendGameEvent('round_end', {
        winnerTeamId,
        reasonText,
        scores: { ...this.scores },
        roundNumber: this.roundNumber,
        isMatchOver,
      });
    }

    if (isMatchOver) {
      this.state = 'MATCH_END';
      this.ui.updateTurnTimer?.(0, this.activeTeam, this.state);
      const label =
        winnerTeamId === 't1'
          ? `${uiMeta.t1Label.replace(/\s*\(\d+\/\d+\)/, '').toUpperCase()} WINS!`
          : `${uiMeta.t2Label.replace(/\s*\(\d+\/\d+\)/, '').toUpperCase()} WINS!`;

      const localWon =
        this.mode === 'online'
          ? winnerTeamId === this.localTeamId
          : winnerTeamId === 't1';
      const xpRes = this.progression.recordMatchResult(localWon);
      const myTeam = this.mode === 'online' ? this.localTeamId : 't1';
      const defeatedPenIds = localWon
        ? [...new Set(this.penList.filter((p) => p.teamId !== myTeam).map((p) => p.penTypeId))]
        : [];
      const newlyUnlockedPens = localWon ? this.progression.unlockPens(defeatedPenIds) : [];
      this.ui.syncProgressionUI?.(this.progression.getState());

      this.ui.showRoundToast(reasonText);
      setTimeout(() => {
        if (this.state === 'MATCH_END') {
          this.ui.showVictoryModal(label, this.scores, this.mode, {
            uiMeta,
            xpRes,
            newlyUnlockedPens,
            progState: this.progression.getState(),
          });
        }
      }, 1100);
      return;
    }

    this.ui.updateTurnTimer?.(0, this.activeTeam, this.state);
    this.ui.showRoundToast(reasonText);
  }

  _sendHostSnapshot(force = false) {
    if (this.mode !== 'online' || !this.roomCtrl.isHost() || this.penList.length === 0) return;
    if (!force && this.state === 'LOADING') return;
    this.onlineSnapshotSeq += 1;

    this.roomCtrl.sendSnapshot({
      type: 'snapshot',
      seq: this.onlineSnapshotSeq,
      state: this.state,
      activeTeam: this.activeTeam,
      activePenId: this.activePenId,
      activeShotPower: this.activeShotPower,
      turnTimeLeft: Number(this.turnTimeLeft.toFixed(2)),
      roundNumber: this.roundNumber,
      scores: { ...this.scores },
      pens: this.penList.map((p) => ({
        id: p.id,
        p: [p.body.position.x, p.body.position.y, p.body.position.z],
        q: [p.body.quaternion.x, p.body.quaternion.y, p.body.quaternion.z, p.body.quaternion.w],
        elim: p.eliminated,
        shield: p.powerState.shieldActiveForEnemyTurn,
        cd: { ...p.powerState.cooldowns },
        slide: p.getDeskSlideSpeed(),
      })),
      clones: this.activeClones.map((c) => ({
        id: c.id,
        ownerId: c.ownerId,
        p: [c.body.position.x, c.body.position.y, c.body.position.z],
        q: [c.body.quaternion.x, c.body.quaternion.y, c.body.quaternion.z, c.body.quaternion.w],
      })),
    });
  }

  _applyHostSnapshot(snap) {
    if (this.penList.length === 0 || !snap) return;

    this.scores = snap.scores ? { ...snap.scores } : this.scores;
    this.roundNumber = snap.roundNumber ?? this.roundNumber;
    this.activeShotPower = snap.activeShotPower ?? null;

    const penPoseMap = {};
    for (const pSnap of snap.pens ?? []) {
      const pen = this.penById.get(pSnap.id);
      if (!pen) continue;
      pen.eliminated = Boolean(pSnap.elim);
      pen.powerState.shieldActiveForEnemyTurn = Boolean(pSnap.shield);
      if (pSnap.cd) {
        pen.powerState.cooldowns = { ...pen.powerState.cooldowns, ...pSnap.cd };
      }
      penPoseMap[pSnap.id] = pSnap;
    }

    this.remoteTargets = {
      pens: penPoseMap,
      clones: snap.clones ?? [],
    };

    const wantedIds = new Set((snap.clones ?? []).map((c) => c.id));
    for (let i = this.activeClones.length - 1; i >= 0; i--) {
      const existing = this.activeClones[i];
      if (!wantedIds.has(existing.id)) {
        existing.dispose();
        this.activeClones.splice(i, 1);
      }
    }
    for (const cSnap of snap.clones ?? []) {
      let existing = this.activeClones.find((c) => c.id === cSnap.id);
      if (!existing) {
        const teamPalette = TEAM_PALETTES[cSnap.ownerId]?.[0] ?? TEAM_PALETTES.t1[0];
        existing = createClonePenEntity({
          ownerId: cSnap.ownerId,
          index: this.activeClones.length,
          primaryColor: teamPalette.primaryColor,
          world: this.world,
          scene: this.scene,
          penPhysicsMaterial: this.penPhysMat,
          x: cSnap.p[0],
          z: cSnap.p[2],
          yawRad: 0,
          massScale: 0.72,
        });
        existing.body.type = CANNON.Body.KINEMATIC;
        existing.body.collisionResponse = false;
        this.activeClones.push(existing);
      }
      existing.body.position.set(cSnap.p[0], cSnap.p[1], cSnap.p[2]);
      existing.body.quaternion.set(cSnap.q[0], cSnap.q[1], cSnap.q[2], cSnap.q[3]);
    }

    const prevState = this.state;
    const prevPenId = this.activePenId;
    this.activeTeam = snap.activeTeam ?? this.activeTeam;
    this.activePenId = snap.activePenId ?? this.activePenId;
    this.state = snap.state ?? this.state;
    if (typeof snap.turnTimeLeft === 'number') {
      this.turnTimeLeft = snap.turnTimeLeft;
    }

    const uiMeta = this._getMatchUiMeta();
    this._updateScoreboardAndShields();
    this.ui.updateTurnTimer?.(this.turnTimeLeft, this.activeTeam, this.state);

    if (this.state === 'AIMING') {
      if (prevState !== 'AIMING' || prevPenId !== this.activePenId) {
        this.ui.hideRoundToast();
        this.aimer.setArmedPower(null);
      }
      this._enableAimerForTurn();
      this._refreshTurnUi();
    } else if (this.state === 'SIMULATING') {
      this.aimer.setEnabled(null);
      this.aimer.hidePreview();
      const activePen = this._getActivePen();
      this.ui.setSimulatingStatus(this.activeTeam, this.activeShotPower, uiMeta);
      if (activePen) {
        this.ui.updatePowerDock(this.activeTeam, false, false, activePen.powerState, uiMeta);
      }
    }
  }

  _handleRemoteFxEvent(event, payload) {
    if (event === 'clash' && payload?.pos) {
      const p = new THREE.Vector3(...payload.pos);
      if (payload.shielded) {
        this.sound.playShieldDeflect();
        this.particles.emitShieldDeflect(p);
      } else {
        this.sound.playPenClash(payload.speed ?? 4);
        this.particles.emitPenSparks(p, Math.min(1.1, (payload.speed ?? 4) / 8.0));
        this.shakeIntensity = Math.min(0.1, Math.max(this.shakeIntensity, 0.08));
      }
    } else if (event === 'shockwave' && payload?.pos) {
      this.particles.emitShockwavePulse(new THREE.Vector3(...payload.pos));
      this.sound.playShockwavePulse();
      this.shakeIntensity = Math.min(0.12, Math.max(this.shakeIntensity, 0.1));
    } else if (event === 'teleport' && payload?.from && payload?.to) {
      this.particles.emitTeleportPortal(
        new THREE.Vector3(...payload.from),
        payload.color ?? 0x38bdf8,
      );
      this.particles.emitTeleportPortal(new THREE.Vector3(...payload.to), 0x7dd3fc);
    } else if (event === 'pen_out' && payload) {
      const koByUs = payload.teamId !== this.localTeamId;
      this.sound.playKnockout(koByUs);
      if (koByUs) this._awardProgressXp(35);
      this.ui.showRoundToast(payload.msg);
      setTimeout(() => {
        if (this.state === 'SIMULATING' || this.state === 'AIMING') {
          this.ui.hideRoundToast();
        }
      }, 1300);
    } else if (event === 'time_up' && payload?.msg) {
      this.sound.playTimerExpired();
      this.ui.showRoundToast(payload.msg);
      setTimeout(() => {
        if (this.state === 'AIMING' || this.state === 'CPU_THINKING') {
          this.ui.hideRoundToast();
        }
      }, 1400);
    } else if (event === 'launch' && payload?.ownerPeerId !== this.myPeerId) {
      if (payload.armedPower && SPECIAL_PHASE_SPECS[payload.armedPower]) {
        const wDur = SPECIAL_PHASE_SPECS[payload.armedPower].windupDur;
        this.sound.playPreAttackMusic?.(payload.armedPower, wDur);
        const shooterPen = payload.penId ? this.penById.get(payload.penId) : null;
        if (shooterPen) {
          const d = new THREE.Vector3(
            ...(Array.isArray(payload.dir) ? payload.dir : [0, 0, shooterPen.teamId === 't1' ? -1 : 1]),
          );
          this._startCinematicCutin(payload.armedPower, shooterPen, d, wDur);
          setTimeout(() => this._endCinematicCutin(), wDur * 1000);
        } else {
          this.ui.showAnimeCutin?.(payload.armedPower, payload.teamId ?? 't2', wDur * 1000);
        }
      } else {
        this.sound.playFlick(payload.powerRatio ?? 0.5, null);
      }
    } else if (event === 'round_end' && payload) {
      this.scores = payload.scores ?? this.scores;
      this.roundNumber = payload.roundNumber ?? this.roundNumber;
      const uiMeta = this._getMatchUiMeta();
      this.ui.updateScoreboard(this.scores, this.targetScore, this.roundNumber, this.mode, uiMeta);

      const wonRound = payload.winnerTeamId === this.localTeamId;
      this.sound.playKnockout(wonRound);
      if (payload.winnerTeamId) {
        this._awardProgressXp(wonRound ? 75 : 25);
      }

      if (payload.isMatchOver) {
        this.state = 'MATCH_END';
        this.ui.updateTurnTimer?.(0, this.activeTeam, this.state);
        const xpRes = this.progression.recordMatchResult(wonRound);
        const defeatedPenIds = wonRound
          ? [...new Set(this.penList.filter((p) => p.teamId !== this.localTeamId).map((p) => p.penTypeId))]
          : [];
        const newlyUnlockedPens = wonRound ? this.progression.unlockPens(defeatedPenIds) : [];
        this.ui.syncProgressionUI?.(this.progression.getState());
        const winnerName =
          payload.winnerTeamId === 't1'
            ? uiMeta.t1Label.replace(/\s*\(\d+\/\d+\)/, '').toUpperCase()
            : uiMeta.t2Label.replace(/\s*\(\d+\/\d+\)/, '').toUpperCase();
        this.ui.showRoundToast(payload.reasonText || 'MATCH OVER!');
        setTimeout(() => {
          if (this.state === 'MATCH_END') {
            this.ui.showVictoryModal(`${winnerName} WINS!`, this.scores, this.mode, {
              uiMeta,
              xpRes,
              newlyUnlockedPens,
              progState: this.progression.getState(),
            });
          }
        }, 1100);
      } else {
        this.state = 'ROUND_END';
        this.ui.updateTurnTimer?.(0, this.activeTeam, this.state);
        this.ui.showRoundToast(payload.reasonText || 'ROUND COMPLETE!');
      }
    }
  }

  _stepPhysicsAndCheckState(dt) {
    // Non-host online clients mirror Host poses cleanly
    if (this.mode === 'online' && !this.roomCtrl.isHost()) {
      if (this.remoteTargets?.pens) {
        const lerpAlpha = Math.min(1, dt * 22);
        for (const pen of this.penList) {
          const target = this.remoteTargets.pens[pen.id];
          if (!target) continue;
          const b = pen.body;
          b.position.x += (target.p[0] - b.position.x) * lerpAlpha;
          b.position.y += (target.p[1] - b.position.y) * lerpAlpha;
          b.position.z += (target.p[2] - b.position.z) * lerpAlpha;
          b.quaternion.set(target.q[0], target.q[1], target.q[2], target.q[3]);
        }
      }
      return;
    }

    const fixedStep = 1 / 120;
    this.world.step(fixedStep, dt, 6);

    for (const pen of this.penList) {
      pen.applyDeskFriction(dt);
    }
    for (const clone of this.activeClones) {
      clone.applyDeskFriction(dt);
    }

    if (this.mode === 'online' && this.roomCtrl.isHost() && this.state === 'SIMULATING') {
      this.onlineSnapshotAccum += dt;
      if (this.onlineSnapshotAccum >= 0.05) {
        this.onlineSnapshotAccum = 0;
        this._sendHostSnapshot(false);
      }
    }

    if (this.state !== 'SIMULATING') return;

    this.simElapsed += dt;

    // Detect per-pen eliminations on enlarged 28x40 desk
    let newlyEliminated = [];
    for (const pen of this.penList) {
      if (!pen.eliminated && pen.hasFallenOff()) {
        pen.eliminated = true;
        pen.powerState.shieldActiveForEnemyTurn = false;
        pen.setAnchored(false);
        newlyEliminated.push(pen);
      }
    }

    const aliveT1 = this._getAlivePens('t1').length;
    const aliveT2 = this._getAlivePens('t2').length;

    if (!this.firstFallenTeam) {
      if (aliveT1 === 0 && aliveT2 > 0) this.firstFallenTeam = 't1';
      else if (aliveT2 === 0 && aliveT1 > 0) this.firstFallenTeam = 't2';
    }

    if (newlyEliminated.length > 0 && aliveT1 > 0 && aliveT2 > 0) {
      const sample = newlyEliminated[0];
      const msg = `${sample.badgeLabel} KNOCKED OUT! · BLUE ${aliveT1} vs RED ${aliveT2}`;
      const goodKo =
        this.mode === 'online' ? sample.teamId !== this.localTeamId : sample.teamId !== 't1';
      this.sound.playKnockout(goodKo);
      if (goodKo) this._awardProgressXp(35);
      this._updateScoreboardAndShields();
      this.ui.showRoundToast(msg);
      if (this.mode === 'online' && this.roomCtrl.isHost()) {
        this.roomCtrl.sendGameEvent('pen_out', { teamId: sample.teamId, msg });
      }
      setTimeout(() => {
        if (this.state === 'SIMULATING' || this.state === 'AIMING') {
          this.ui.hideRoundToast();
        }
      }, 1300);
    }

    if (aliveT1 === 0 && aliveT2 === 0) {
      if (this.firstFallenTeam === 't1') {
        this._handleRoundResolution('t2', 'BLUE TEAM WIPED OUT FIRST! · POINT TO RED');
      } else if (this.firstFallenTeam === 't2') {
        this._handleRoundResolution('t1', 'RED TEAM WIPED OUT FIRST! · POINT TO BLUE');
      } else {
        this._handleRoundResolution(null, 'DOUBLE WIPEOUT! · DRAW ROUND');
      }
      return;
    }

    const allPensSettled = this.penList.every((p) => p.eliminated || p.isSettled());
    const clonesSettled =
      this.activeClones.length === 0 ||
      this.simElapsed > 3.0 ||
      this.activeClones.every((c) => c.hasFallenOff() || c.isSettled());

    const shooterPen = this.shockwaveShooterPenId
      ? this.penById.get(this.shockwaveShooterPenId)
      : null;

    if (
      this.shockwavePending &&
      shooterPen &&
      !this.smallMagic?.isRunningWindup() &&
      this.simElapsed > 0.25 &&
      !shooterPen.eliminated &&
      !shooterPen.hasFallenOff() &&
      shooterPen.isSettled()
    ) {
      this.shockwavePending = false;
      this._triggerShockwaveFrom(shooterPen);
      this.settleTimer = 0;
      return;
    }

    if (this.shockwaveGraceTimer > 0) {
      this.shockwaveGraceTimer = Math.max(0, this.shockwaveGraceTimer - dt);
      return;
    }

    if ((aliveT1 === 0 || aliveT2 === 0) && this.simElapsed > 0.65 && (allPensSettled || this.simElapsed > 2.2)) {
      if (aliveT1 === 0) {
        const msg =
          this.teamSize === 1 && this.activeTeam === 't1'
            ? 'BLUE SELF-RING-OUT! · POINT TO RED'
            : this.teamSize === 1
              ? 'KNOCKOUT! · POINT TO RED'
              : 'BLUE SQUAD ELIMINATED! · POINT TO RED';
        this._handleRoundResolution('t2', msg);
      } else {
        const msg =
          this.teamSize === 1 && this.activeTeam === 't2'
            ? 'RED SELF-RING-OUT! · POINT TO BLUE'
            : this.teamSize === 1
              ? 'KNOCKOUT! · POINT TO BLUE'
              : 'RED SQUAD ELIMINATED! · POINT TO BLUE';
        this._handleRoundResolution('t1', msg);
      }
      return;
    }

    if (
      aliveT1 > 0 &&
      aliveT2 > 0 &&
      !this.smallMagic?.isRunningWindup() &&
      this.simElapsed > 0.25 &&
      allPensSettled &&
      clonesSettled
    ) {
      this.settleTimer += dt;
      if (this.settleTimer > 0.16) {
        this._switchTurn();
      }
    } else {
      this.settleTimer = 0;
    }

    if (this.simElapsed > 10.5) {
      if (aliveT1 === 0) this._handleRoundResolution('t2', 'POINT TO RED TEAM');
      else if (aliveT2 === 0) this._handleRoundResolution('t1', 'POINT TO BLUE TEAM');
      else this._switchTurn();
    }
  }

  _loop = () => {
    requestAnimationFrame(this._loop);

    const now = performance.now();
    const rawDt = Math.min(0.5, Math.max(0.001, (now - this.lastTime) / 1000));
    const dt = Math.min(0.05, rawDt);
    this.lastTime = now;
    const timeSec = now * 0.001;

    if (this.state === 'TITLE') {
      const sway = Math.sin(timeSec * 0.35);
      this.camera.position.set(sway * 18.0, 42.0, 48.0);
      this.controls.target.set(0, 0.2, -4.0);
      this.controls.update();
    } else if (this.cinematicCam) {
      const c = this.cinematicCam;
      c.elapsed += dt;
      const swoopP = Math.min(1, c.elapsed / Math.max(0.22, c.dur * 0.3));
      const ease = 1 - Math.pow(1 - swoopP, 3);
      const dollyShift = (c.elapsed / c.dur) * 1.65;
      this.camera.position.lerpVectors(c.startPos, c.endPos, ease);
      this.camera.position.addScaledVector(c.perp, -dollyShift * ease);
      this.controls.target.lerpVectors(c.startTarget, c.endTarget, ease);
      this.camera.lookAt(this.controls.target);
    } else if (this.cameraLerp) {
      this.cameraLerp.t = Math.min(1, this.cameraLerp.t + dt * (this.cameraLerp.speed ?? 3.4));
      const ease = 1 - Math.pow(1 - this.cameraLerp.t, 3);
      this.camera.position.lerpVectors(this.cameraLerp.startPos, this.cameraLerp.endPos, ease);
      this.controls.target.lerpVectors(
        this.cameraLerp.startTarget,
        this.cameraLerp.endTarget,
        ease,
      );
      this.controls.update();
      if (this.cameraLerp.t >= 1) this.cameraLerp = null;
    } else {
      this.controls.update();
    }

    if (this.state !== 'PAUSED') {
      if (this.state === 'AIMING' && (this.mode !== 'online' || this.roomCtrl.isHost())) {
        this.turnTimeLeft = Math.max(0, this.turnTimeLeft - rawDt);
        const whole = Math.ceil(this.turnTimeLeft);
        if (whole !== this.lastTurnTickWhole) {
          this.lastTurnTickWhole = whole;
          this.ui.updateTurnTimer?.(this.turnTimeLeft, this.activeTeam, this.state);
          if (whole <= 5 && whole > 0) {
            this.sound.playTimerTick(whole <= 3);
          }
        }
        if (this.mode === 'online' && this.roomCtrl.isHost()) {
          this.turnTimerHostSnapAccum += rawDt;
          if (this.turnTimerHostSnapAccum >= 0.45) {
            this.turnTimerHostSnapAccum = 0;
            this._sendHostSnapshot(false);
          }
        }
        if (this.turnTimeLeft <= 0) {
          this.aimer.setEnabled(null);
          this.aimer.hidePreview();
          this.sound.playTimerExpired();
          const timedOutLabel =
            this.activeTeam === 't1' ? 'BLUE TIME UP! · TURN SKIPPED' : 'RED TIME UP! · TURN SKIPPED';
          this.ui.showRoundToast(timedOutLabel);
          if (this.mode === 'online' && this.roomCtrl.isHost()) {
            this.roomCtrl.sendGameEvent('time_up', { msg: timedOutLabel });
          }
          setTimeout(() => {
            if (this.state === 'AIMING' || this.state === 'CPU_THINKING') {
              this.ui.hideRoundToast();
            }
          }, 1400);
          this._switchTurn();
        }
      }

      if (this.state === 'CPU_THINKING' && this.cpuShotPlan) {
        this.cpuTimer += dt;
        const cpuPen = this._getActivePen();
        if (cpuPen && this.cpuTimer > 0.35 && this.cpuTimer < 1.15) {
          this.aimer.showPreviewTrajectory(
            cpuPen,
            this.cpuShotPlan.strikeOffsetZ,
            this.cpuShotPlan.dir,
            this.cpuShotPlan.powerRatio,
            timeSec,
          );
        }
        if (this.cpuTimer >= 1.2) {
          this.aimer.hidePreview();
          const plan = this.cpuShotPlan;
          this.cpuShotPlan = null;
          if (cpuPen) {
            this._executeLaunch(cpuPen, plan.dir, plan.powerRatio, plan.anchorWorld);
          }
        }
      }

      if (this.state === 'ROUND_END' && (this.mode !== 'online' || this.roomCtrl.isHost())) {
        this.roundEndTimer += dt;
        if (this.roundEndTimer >= 2.0) {
          this.roundNumber += 1;
          this.activeTeam = this.roundNumber % 2 === 1 ? 't1' : 't2';
          this._resetPensForRound();
          this.ui.hideRoundToast();
          this._updateScoreboardAndShields();
          this._beginTurn();
          if (this.mode === 'online' && this.roomCtrl.isHost()) {
            this._sendHostSnapshot(true);
          }
        }
      }

      this.smallMagic?.update(dt);
      for (let i = this.activeClones.length - 1; i >= 0; i--) {
        const c = this.activeClones[i];
        if (typeof c.hitTimer === 'number') {
          c.hitTimer -= dt;
          if (c.hitTimer <= 0) {
            this.particles.emitCloneTrail(c.body.position, 2);
            c.disposed = true;
            c.dispose();
            this.activeClones.splice(i, 1);
          }
        }
      }
      this._stepPhysicsAndCheckState(dt);
      this.particles.update(dt);
      this.aimer.update(timeSec);

      if (this.penList.length > 0 && this.state === 'SIMULATING' && !this.smallMagic?.isRunningWindup()) {
        const shooterPen = this._getActivePen();
        if (shooterPen) {
          if (this.activeShotPower === 'lightning' && shooterPen.body.velocity.lengthSquared() > 1.5) {
            this.particles.emitCyanTrail(shooterPen.body.position, 1);
          } else if (this.activeShotPower === 'strength') {
            this.particles.emitFieryEmbers(shooterPen.body.position, 1);
          } else if (this.activeShotPower === 'clone') {
            this.particles.emitCloneTrail(shooterPen.body.position, 1);
          }
        }
        if (this.activeShotPower !== 'lightning' && this.activeShotPower !== 'strength') {
          for (const p of this.penList) {
            if (!p.eliminated && p.getDeskSlideSpeed() > 3.8 && Math.random() < 0.45) {
              this.particles.emitGlideTrail(p.body.position, p.primaryHex);
            }
          }
        }
        for (const clone of this.activeClones) {
          if (!clone.hasFallenOff() && clone.body.velocity.lengthSquared() > 1.2 && Math.random() < 0.45) {
            this.particles.emitCloneTrail(clone.body.position, 1);
          }
        }
      }

      if (this.penList.length > 0 && (this.state === 'SIMULATING' || this.state === 'ROUND_END')) {
        let maxSlide = 0;
        for (const p of this.penList) {
          maxSlide = Math.max(maxSlide, p.getDeskSlideSpeed(), this.remoteTargets?.pens?.[p.id]?.slide ?? 0);
        }
        this.sound.updateDeskSlide(maxSlide);
      } else {
        this.sound.updateDeskSlide(0);
      }
    } else {
      this.sound.updateDeskSlide(0);
    }

    for (const pen of this.penList) {
      const isTurnOwnerPen =
        (this.state === 'AIMING' || this.state === 'CPU_THINKING') &&
        pen.id === this.activePenId &&
        !pen.eliminated &&
        (this.mode !== 'online' || pen.ownerPeerId === this.myPeerId);

      const visualPower =
        pen.id === this.activePenId
          ? this.state === 'SIMULATING'
            ? this.activeShotPower
            : this.state === 'AIMING' || this.state === 'CPU_THINKING'
              ? pen.powerState.selected
              : null
          : null;

      const isShielded =
        !pen.eliminated &&
        (pen.powerState.shieldActiveForEnemyTurn ||
          (pen.id === this.activePenId &&
            (this.state === 'AIMING' || this.state === 'CPU_THINKING') &&
            pen.powerState.selected === 'shield'));

      pen.syncVisual(timeSec, isTurnOwnerPen, visualPower, isShielded);
    }

    for (const clone of this.activeClones) {
      const fade = Math.max(0.25, 1 - Math.max(0, this.simElapsed - 2.2) / 1.0);
      clone.syncVisual(timeSec, fade);
    }

    if (this.shakeIntensity > 0.002) {
      const ox = (Math.random() - 0.5) * this.shakeIntensity;
      const oy = (Math.random() - 0.5) * this.shakeIntensity * 0.7;
      const oz = (Math.random() - 0.5) * this.shakeIntensity * 0.6;
      this.camera.position.x += ox;
      this.camera.position.y += oy;
      this.camera.position.z += oz;
      this.composer.render();
      this.camera.position.x -= ox;
      this.camera.position.y -= oy;
      this.camera.position.z -= oz;
      this.shakeIntensity *= Math.exp(-11 * dt);
    } else {
      this.composer.render();
    }
  };
}
