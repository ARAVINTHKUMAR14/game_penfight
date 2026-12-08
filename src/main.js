import './style.css';
import { PenFightGame } from './game.js';

if (new URLSearchParams(window.location.search).has('patch-shot')) {
  document.body.classList.add('patch-shot');
}
import { POWER_IDS, POWERS } from './powers.js';
import { MAX_UPGRADE_LEVEL } from './progression.js';
import { PEN_TYPES, getPenTypeById } from './pensCatalog.js';

const ui = {
  canvas: document.getElementById('game-canvas'),
  loadingOverlay: document.getElementById('loading-overlay'),
  titleModal: document.getElementById('title-modal'),
  upgradesModal: document.getElementById('upgrades-modal'),
  onlineModal: document.getElementById('online-modal'),
  hud: document.getElementById('hud'),
  pauseModal: document.getElementById('pause-modal'),
  victoryModal: document.getElementById('victory-modal'),
  creditsModal: document.getElementById('credits-modal'),

  p1Card: document.getElementById('p1-card'),
  p2Card: document.getElementById('p2-card'),
  p1Label: document.querySelector('#p1-card .player-name'),
  p2Label: document.getElementById('p2-label'),
  p1ScoreNum: document.getElementById('p1-score-num'),
  p2ScoreNum: document.getElementById('p2-score-num'),
  p1Pips: document.getElementById('p1-pips'),
  p2Pips: document.getElementById('p2-pips'),
  p1ShieldTag: document.getElementById('p1-shield-tag'),
  p2ShieldTag: document.getElementById('p2-shield-tag'),
  roundText: document.getElementById('round-text'),
  targetText: document.getElementById('target-text'),
  turnPill: document.getElementById('turn-pill'),
  turnTimer: document.getElementById('turn-timer'),
  aimMeter: document.getElementById('aim-meter'),
  aimBarFill: document.getElementById('aim-bar-fill'),
  aimReadoutText: document.getElementById('aim-readout-text'),
  roundToast: document.getElementById('round-toast'),
  levelUpToast: document.getElementById('levelup-toast'),
  hudLevelPill: document.getElementById('hud-level-pill'),
  animeCutin: document.getElementById('anime-cutin'),
  cutinKana: document.getElementById('cutin-kana'),
  cutinTitle: document.getElementById('cutin-title'),
  _cutinHideTimer: null,

  powerDock: document.getElementById('power-dock'),
  powerOwnerBadge: document.getElementById('power-owner-badge'),
  powerDockHint: document.getElementById('power-dock-hint'),
  powerButtons: [...document.querySelectorAll('.power-btn[data-power]')],

  btnCamToggle: document.getElementById('btn-cam-toggle'),
  btnMute: document.getElementById('btn-mute'),
  btnPause: document.getElementById('btn-pause'),
  pauseCamSelect: document.getElementById('pause-cam-select'),
  pauseVolume: document.getElementById('pause-volume'),
  pauseVolumeVal: document.getElementById('pause-volume-val'),
  btnResume: document.getElementById('btn-resume'),
  btnRestartMatch: document.getElementById('btn-restart-match'),

  victoryHeading: document.getElementById('victory-heading'),
  victorySub: document.getElementById('victory-sub'),
  victoryLevelBadge: document.getElementById('victory-level-badge'),
  victoryXpGained: document.getElementById('victory-xp-gained'),
  victoryXpBar: document.getElementById('victory-xp-bar'),
  victoryCaptureBox: document.getElementById('victory-capture-box'),
  victoryCaptureList: document.getElementById('victory-capture-list'),
  btnPlayAgain: document.getElementById('btn-play-again'),

  titleLevelBadge: document.getElementById('title-level-badge'),
  titlePenBadge: document.getElementById('title-pen-badge'),
  titleSigBadge: document.getElementById('title-sig-badge'),
  titlePointsBadge: document.getElementById('title-points-badge'),
  titleXpBar: document.getElementById('title-xp-bar'),
  btnStartMatch: document.getElementById('btn-start-match'),
  titleTargetGroup: document.getElementById('title-target-group'),
  titleAiDiffGroup: document.getElementById('title-ai-diff-group'),

  upgPlayerName: document.getElementById('upg-player-name'),
  upgPointsBadge: document.getElementById('upg-points-badge'),
  upgLevelText: document.getElementById('upg-level-text'),
  upgXpText: document.getElementById('upg-xp-text'),
  upgXpBar: document.getElementById('upg-xp-bar'),
  upgButtons: [...document.querySelectorAll('[data-upgrade]')],
  sigButtons: [...document.querySelectorAll('[data-sig-power]')],
  arsenalCountBadge: document.getElementById('arsenal-count-badge'),
  penArsenalGrid: document.getElementById('pen-arsenal-grid'),

  onlineSdkBanner: document.getElementById('online-sdk-banner'),
  onlineMyLoadout: document.getElementById('online-my-loadout'),
  onlineConnectPanel: document.getElementById('online-connect-panel'),
  onlineRoomPanel: document.getElementById('online-room-panel'),
  onlineCodeInput: document.getElementById('online-code-input'),
  onlineRoomCode: document.getElementById('online-room-code'),
  onlineFormatBadge: document.getElementById('online-format-badge'),
  onlineT1Roster: document.getElementById('online-t1-roster'),
  onlineT2Roster: document.getElementById('online-t2-roster'),
  onlineHostControls: document.getElementById('online-host-controls'),
  btnOnlineCreate: document.getElementById('btn-online-create'),
  btnOnlineQuick: document.getElementById('btn-online-quick'),
  btnOnlineJoin: document.getElementById('btn-online-join'),
  btnOnlineSwitchTeam: document.getElementById('btn-online-switch-team'),
  btnOnlineInvite: document.getElementById('btn-online-invite'),
  btnOnlineStart: document.getElementById('btn-online-start'),
  onlineStatusMsg: document.getElementById('online-status-msg'),

  hideLoading() {
    this.loadingOverlay.classList.add('hidden');
  },

  hideAllModals() {
    this.titleModal.classList.add('hidden');
    this.upgradesModal.classList.add('hidden');
    this.onlineModal.classList.add('hidden');
    this.pauseModal.classList.add('hidden');
    this.victoryModal.classList.add('hidden');
    this.creditsModal.classList.add('hidden');
    this.roundToast.classList.add('hidden');
  },

  showTitleScreen() {
    this.titleModal.classList.remove('hidden');
  },

  showUpgradesModal() {
    this.upgradesModal.classList.remove('hidden');
  },

  hideUpgradesModal() {
    this.upgradesModal.classList.add('hidden');
  },

  showOnlineModal() {
    this.onlineModal.classList.remove('hidden');
  },

  hideOnlineModal() {
    this.onlineModal.classList.add('hidden');
  },

  showHUD() {
    this.hud.classList.remove('hidden');
  },

  hideHUD() {
    this.hideAnimeCutin();
    this.hud.classList.add('hidden');
  },

  showAnimeCutin(powerId, teamId = 't1', durationMs = 1050) {
    if (!this.animeCutin) return;
    if (this._cutinHideTimer) {
      clearTimeout(this._cutinHideTimer);
      this._cutinHideTimer = null;
    }

    const CUTIN_COPY = {
      lightning: { kana: '雷速一閃 · LIGHTNING ART', title: 'LIGHTNING SPEED!!' },
      strength: { kana: '剛力粉砕 · HEAVY IMPACT', title: 'SUPER STRENGTH!!' },
      clone: { kana: '分身幻影 · MIRAGE SLASH', title: 'TELEPORT CLONE!!' },
      shield: { kana: '鉄壁錨陣 · GUARD SEAL', title: 'ANCHOR SHIELD!!' },
      shockwave: { kana: '衝撃波紋 · INK VORTEX', title: 'SHOCKWAVE!!' },
    };
    const copy = CUTIN_COPY[powerId] ?? { kana: '奥義発動 · SPECIAL ART', title: 'SPECIAL ATTACK!!' };
    const sidePrefix = teamId === 't1' ? 'BLUE' : 'RED';

    this.animeCutin.dataset.element = powerId;
    this.cutinKana.textContent = `${sidePrefix} · ${copy.kana}`;
    this.cutinTitle.textContent = copy.title;
    this.animeCutin.classList.remove('active');
    void this.animeCutin.offsetWidth;
    this.animeCutin.classList.add('active');

    this._cutinHideTimer = setTimeout(() => {
      this.hideAnimeCutin();
    }, Math.max(20000, durationMs * 12));
  },

  hideAnimeCutin() {
    if (!this.animeCutin) return;
    if (this._cutinHideTimer) {
      clearTimeout(this._cutinHideTimer);
      this._cutinHideTimer = null;
    }
    this.animeCutin.classList.remove('active');
  },

  showPauseMenu() {
    const isOnline = game.mode === 'online';
    this.btnRestartMatch.classList.toggle('hidden', isOnline && !game.roomCtrl.isHost());
    this.pauseModal.classList.remove('hidden');
    this.btnResume.focus();
  },

  hidePauseMenu() {
    this.pauseModal.classList.add('hidden');
  },

  showRoundToast(msg) {
    this.roundToast.textContent = msg;
    this.roundToast.classList.remove('hidden');
  },

  hideRoundToast() {
    this.roundToast.classList.add('hidden');
  },

  showLevelUpToast(newLevel, availablePoints) {
    this.levelUpToast.textContent = `LEVEL UP · LV ${newLevel}! (${availablePoints} PT READY)`;
    this.levelUpToast.classList.remove('hidden');
    clearTimeout(this._levelToastTimer);
    this._levelToastTimer = setTimeout(() => {
      this.levelUpToast.classList.add('hidden');
    }, 2600);
  },

  showVictoryModal(heading, scores, mode, extra = {}) {
    this.roundToast.classList.add('hidden');
    this.victoryHeading.textContent = heading;
    const t1Name = extra.uiMeta?.t1Label?.replace(/\s*\(\d+\/\d+\)/, '') ?? 'Blue Team';
    const t2Name = extra.uiMeta?.t2Label?.replace(/\s*\(\d+\/\d+\)/, '') ?? 'Red Team';
    const s1 = scores.t1 ?? scores.p1 ?? 0;
    const s2 = scores.t2 ?? scores.p2 ?? 0;
    this.victorySub.textContent = `Final Score — ${t1Name} ${s1} : ${s2} ${t2Name}`;

    if (extra.progState) {
      this.victoryLevelBadge.textContent = `LV ${extra.progState.level}`;
      this.victoryXpBar.max = extra.progState.xpToNext;
      this.victoryXpBar.value = extra.progState.xp;
    }
    this.victoryXpGained.textContent = extra.xpRes
      ? `+${extra.xpRes.xpGained} XP${extra.xpRes.leveledUp ? ' · LEVEL UP!' : ''}`
      : 'MATCH COMPLETE';

    const guestOnline = mode === 'online' && !game.roomCtrl.isHost();
    this.btnPlayAgain.disabled = guestOnline;
    this.btnPlayAgain.textContent = guestOnline ? 'Waiting for Host Rematch...' : 'Play Again';

    const unlocked = extra.newlyUnlockedPens ?? [];
    if (unlocked.length > 0) {
      this.victoryCaptureBox.classList.remove('hidden');
      const rows = unlocked.map((penType) => {
        const row = document.createElement('div');
        row.className = 'capture-row';

        const left = document.createElement('div');
        left.className = 'capture-row-left';
        const swatch = document.createElement('span');
        swatch.className = 'pen-swatch';
        swatch.style.background = `linear-gradient(135deg, ${penType.primaryHex}, ${penType.inkHex})`;

        const textWrap = document.createElement('div');
        const titleEl = document.createElement('div');
        titleEl.className = 'capture-pen-name';
        titleEl.textContent = `${penType.name} (${penType.tier})`;
        const subEl = document.createElement('div');
        subEl.className = 'capture-pen-sub';
        subEl.textContent = penType.tagline;
        textWrap.append(titleEl, subEl);
        left.append(swatch, textWrap);

        const equipBtn = document.createElement('button');
        equipBtn.className = 'btn-mini';
        equipBtn.type = 'button';
        const alreadyEquipped = game.progression.state.equippedPenId === penType.id;
        equipBtn.textContent = alreadyEquipped ? 'Equipped' : 'Equip Now';
        equipBtn.disabled = alreadyEquipped;
        equipBtn.addEventListener('click', () => {
          game.sound.playUiClick();
          if (game.progression.equipPen(penType.id)) {
            this.syncProgressionUI(game.progression.getState());
            void game.roomCtrl.updateMyProfile(game.progression.getOnlineProfile());
            equipBtn.textContent = 'Equipped ✓';
            equipBtn.disabled = true;
          }
        });

        row.append(left, equipBtn);
        return row;
      });
      this.victoryCaptureList.replaceChildren(...rows);
    } else {
      this.victoryCaptureBox.classList.add('hidden');
      this.victoryCaptureList.replaceChildren();
    }

    this.victoryModal.classList.remove('hidden');
  },

  syncProgressionUI(prog) {
    if (!prog) return;
    const sigName = POWERS[prog.signaturePower]?.name ?? 'Teleport Clone';
    const ownedSet = new Set(prog.ownedPenIds ?? ['classic_bic']);
    const equippedPen = getPenTypeById(prog.equippedPenId);

    this.hudLevelPill.textContent = `LV ${prog.level}`;

    this.titleLevelBadge.textContent = `LV ${prog.level}`;
    this.titlePenBadge.textContent = `${equippedPen.name} (${ownedSet.size}/${PEN_TYPES.length})`;
    this.titleSigBadge.textContent = `Signature: ${sigName}`;
    this.titlePointsBadge.textContent =
      prog.availablePoints > 0 ? `${prog.availablePoints} PT FREE` : `${prog.xp}/${prog.xpToNext} XP`;
    this.titleXpBar.max = prog.xpToNext;
    this.titleXpBar.value = prog.xp;

    if (document.activeElement !== this.upgPlayerName) {
      this.upgPlayerName.value = prog.playerName;
    }
    this.upgPointsBadge.textContent = `${prog.availablePoints} PT AVAILABLE`;
    this.upgLevelText.textContent = `LEVEL ${prog.level}`;
    this.upgXpText.textContent = `${prog.xp} / ${prog.xpToNext} XP`;
    this.upgXpBar.max = prog.xpToNext;
    this.upgXpBar.value = prog.xp;

    for (const key of ['powerLv', 'spinLv', 'specialLv']) {
      const lv = prog.upgrades[key] ?? 0;
      const valEl = document.getElementById(`upg-val-${key}`);
      if (valEl) valEl.textContent = `LV ${lv}/${MAX_UPGRADE_LEVEL}`;
    }

    for (const btn of this.upgButtons) {
      const key = btn.dataset.upgrade;
      const lv = prog.upgrades[key] ?? 0;
      const maxed = lv >= MAX_UPGRADE_LEVEL;
      btn.disabled = maxed || prog.availablePoints <= 0;
      btn.textContent = maxed ? 'MAXED' : '+ Upgrade';
    }

    for (const btn of this.sigButtons) {
      btn.classList.toggle('selected', btn.dataset.sigPower === prog.signaturePower);
    }

    this.arsenalCountBadge.textContent = `${ownedSet.size} / ${PEN_TYPES.length} UNLOCKED`;
    const cards = PEN_TYPES.map((penType) => {
      const owned = ownedSet.has(penType.id);
      const isEquipped = prog.equippedPenId === penType.id;
      const card = document.createElement('div');
      card.className = `pen-card${isEquipped ? ' equipped' : ''}${owned ? '' : ' locked'}`;
      card.dataset.penId = penType.id;

      const top = document.createElement('div');
      top.className = 'pen-card-top';
      const swatch = document.createElement('span');
      swatch.className = 'pen-swatch';
      swatch.style.background = `linear-gradient(135deg, ${penType.primaryHex}, ${penType.inkHex})`;
      const headerMeta = document.createElement('div');
      const titleEl = document.createElement('div');
      titleEl.className = 'pen-card-title';
      titleEl.textContent = penType.name;
      const tierEl = document.createElement('div');
      tierEl.className = 'pen-card-tier';
      tierEl.textContent = `${penType.tier} · ${penType.shape}`;
      headerMeta.append(titleEl, tierEl);
      top.append(swatch, headerMeta);

      const abId = penType.id === 'classic_bic' ? prog.signaturePower : (penType.abilityId ?? 'lightning');
      const ab = POWERS[abId] ?? POWERS.lightning;
      const statsEl = document.createElement('div');
      statsEl.className = 'pen-card-stats';
      statsEl.textContent = `Specialty: ${ab.name} · WT ${penType.massMult.toFixed(2)}x · SPD ${penType.speedMult.toFixed(2)}x`;

      const actionBtn = document.createElement('button');
      actionBtn.className = 'pen-card-btn';
      actionBtn.type = 'button';
      if (isEquipped) {
        actionBtn.textContent = 'Equipped';
        actionBtn.disabled = true;
      } else if (owned) {
        actionBtn.textContent = 'Equip Pen';
        actionBtn.addEventListener('click', () => {
          game.sound.playUiClick();
          if (game.progression.equipPen(penType.id)) {
            this.syncProgressionUI(game.progression.getState());
            void game.roomCtrl.updateMyProfile(game.progression.getOnlineProfile());
            if (game.state === 'TITLE') {
              game._rebuildPens(game._buildLocalPenConfigs('2p', 1));
              game._resetPensForRound();
            }
          }
        });
      } else {
        actionBtn.textContent = 'Win Match to Capture';
        actionBtn.disabled = true;
      }

      card.append(top, statsEl, actionBtn);
      return card;
    });
    this.penArsenalGrid.replaceChildren(...cards);

    this.onlineMyLoadout.textContent = `${prog.playerName} · LV ${prog.level} · ${equippedPen.name} · ${sigName}`;
  },

  prefillInviteRoomCode(code) {
    this.onlineCodeInput.value = code;
    this.onlineStatusMsg.textContent = `Invite code ${code} ready — click Join Room!`;
  },

  syncOnlineUI(summary) {
    if (!summary) return;
    const sdkOk = summary.sdkAvailable;
    this.onlineSdkBanner.classList.toggle('hidden', sdkOk);
    this.btnOnlineCreate.disabled = !sdkOk;
    this.btnOnlineQuick.disabled = !sdkOk;
    this.btnOnlineJoin.disabled = !sdkOk;

    this.onlineConnectPanel.classList.toggle('hidden', summary.connected);
    this.onlineRoomPanel.classList.toggle('hidden', !summary.connected);

    if (!summary.connected) return;

    const teamSize = summary.teamSize || 1;
    this.onlineRoomCode.textContent = summary.code || '------';
    this.onlineFormatBadge.textContent = `${teamSize}V${teamSize}`;

    const renderTeamRoster = (container, members) => {
      const nodes = [];
      for (const m of members) {
        const row = document.createElement('div');
        row.className = 'roster-entry';
        const nameEl = document.createElement('div');
        nameEl.className = 'roster-name';
        nameEl.textContent = `${m.name}${m.isMe ? ' (You)' : ''} · LV ${m.level}`;
        const pwrEl = document.createElement('div');
        pwrEl.className = 'roster-power';
        const penName = getPenTypeById(m.equippedPenId).name;
        pwrEl.textContent = `${penName} · ${POWERS[m.signaturePower]?.name ?? m.signaturePower}`;
        row.append(nameEl, pwrEl);
        nodes.push(row);
      }
      if (nodes.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'roster-entry subtle';
        empty.textContent = teamSize > 1 ? `Waiting or AI Squad (${teamSize})` : 'Waiting for rival...';
        nodes.push(empty);
      } else if (members.length < teamSize) {
        const note = document.createElement('div');
        note.className = 'roster-entry subtle';
        note.textContent = `Open slots: ${teamSize - members.length} (Captain commands squad)`;
        nodes.push(note);
      }
      container.replaceChildren(...nodes);
    };

    renderTeamRoster(this.onlineT1Roster, summary.t1Members ?? []);
    renderTeamRoster(this.onlineT2Roster, summary.t2Members ?? []);

    this.onlineHostControls.classList.toggle('hidden', !summary.isHost);
    this.btnOnlineStart.classList.toggle('hidden', !summary.isHost);

    document.querySelectorAll('[data-host-teamsize]').forEach((b) => {
      b.classList.toggle('selected', Number(b.dataset.hostTeamsize) === teamSize);
    });

    if (summary.isHost) {
      this.btnOnlineStart.disabled = !summary.readyToStart;
      this.btnOnlineStart.textContent = summary.readyToStart
        ? `Start ${teamSize}v${teamSize} Match`
        : 'Waiting for Friend to Join...';
      this.onlineStatusMsg.textContent = summary.readyToStart
        ? `Ready for ${teamSize}v${teamSize}! Switch teams or hit Start Match.`
        : `Room ${summary.code} open (${teamSize}v${teamSize}) — share code or invite link.`;
    } else {
      this.onlineStatusMsg.textContent = `Joined ${teamSize}v${teamSize} room! Waiting for Host to start...`;
    }
  },

  updateScoreboard(scores, targetScore, roundNumber, mode, uiMeta = null) {
    const s1 = scores.t1 ?? scores.p1 ?? 0;
    const s2 = scores.t2 ?? scores.p2 ?? 0;
    const teamSize = uiMeta?.teamSize ?? 1;

    this.p1Label.textContent = uiMeta?.t1Label ?? 'P1 BLUE';
    this.p2Label.textContent = uiMeta?.t2Label ?? (mode === 'cpu' ? 'SMART AI' : 'P2 RED');
    this.p1ScoreNum.textContent = String(s1);
    this.p2ScoreNum.textContent = String(s2);
    this.roundText.textContent = teamSize > 1 ? `ROUND ${roundNumber} · ${teamSize}V${teamSize}` : `ROUND ${roundNumber}`;
    this.targetText.textContent = `FIRST TO ${targetScore}`;

    const makePips = (container, count, activeClass) => {
      const nodes = [];
      for (let i = 0; i < targetScore; i++) {
        const pip = document.createElement('span');
        pip.className = i < count ? `pip ${activeClass}` : 'pip';
        nodes.push(pip);
      }
      container.replaceChildren(...nodes);
    };

    makePips(this.p1Pips, s1, 'filled-p1');
    makePips(this.p2Pips, s2, 'filled-p2');
  },

  updateShieldTags(p1Shielded, p2Shielded) {
    this.p1ShieldTag.classList.toggle('hidden', !p1Shielded);
    this.p2ShieldTag.classList.toggle('hidden', !p2Shielded);
  },

  updateTurnTimer(secondsLeft, activeTeam, gameState) {
    const secs = Math.max(0, Math.ceil(Number(secondsLeft) || 0));
    this.turnTimer.classList.remove('p1', 'p2', 'warning', 'danger');
    this.turnTimer.classList.add(activeTeam === 't1' ? 'p1' : 'p2');
    if (gameState !== 'AIMING' && gameState !== 'CPU_THINKING') {
      this.turnTimer.textContent = '--';
      return;
    }
    this.turnTimer.textContent = `${secs}s`;
    if (secs <= 5) {
      this.turnTimer.classList.add('danger');
    } else if (secs <= 10) {
      this.turnTimer.classList.add('warning');
    }
  },

  updatePowerDock(activeTeam, isCpu, canSelect, penPowerState, uiMeta = null) {
    const cssSide = activeTeam === 't1' ? 'p1' : 'p2';
    this.powerOwnerBadge.classList.remove('p1', 'p2');
    this.powerOwnerBadge.classList.add(cssSide);

    const isOnline = Boolean(uiMeta?.isOnline);
    const badgeTag = uiMeta?.activeBadge ? `${uiMeta.activeBadge} ` : '';

    if (isOnline) {
      const isOurSide = activeTeam === uiMeta.localTeamId;
      this.powerOwnerBadge.textContent = isOurSide
        ? `${badgeTag}ALL 5 POWERS`
        : `RIVAL ${badgeTag}· POWERS`;
      this.powerDockHint.textContent =
        'All 5 anime powers unlocked per pen · Press Q E R F Space before flicking';
    } else {
      if (isCpu) {
        this.powerOwnerBadge.textContent = `AI ${badgeTag}POWERS`;
      } else {
        this.powerOwnerBadge.textContent = `${badgeTag}ALL 5 POWERS`;
      }
      this.powerDockHint.textContent =
        uiMeta?.teamSize > 1
          ? 'Drag any alive pen or press Q E R F Space (or 1–5) · Right-drag orbits desk'
          : 'Click or press Q E R F Space (or 1–5) before flicking · Right-drag orbits desk';
    }

    for (const btn of this.powerButtons) {
      const powerId = btn.dataset.power;
      const cd = penPowerState.cooldowns[powerId] ?? 0;
      const isArmed = penPowerState.selected === powerId;
      const statusEl = btn.querySelector(`[data-status-for="${powerId}"]`);

      btn.classList.toggle('armed', isArmed);
      btn.classList.toggle('on-cooldown', cd > 0);
      btn.classList.remove('sig-equipped', 'locked-online');
      btn.disabled = !canSelect || cd > 0;

      if (statusEl) {
        if (isArmed) {
          statusEl.textContent = 'ARMED';
        } else if (cd > 0) {
          statusEl.textContent = `CD ${cd}`;
        } else {
          statusEl.textContent = 'READY';
        }
      }
    }
  },

  updateTurnBanner(activeTeam, isCpu, armedPowerId = null, uiMeta = null) {
    this.p1Card.classList.toggle('active-turn', activeTeam === 't1');
    this.p2Card.classList.toggle('active-turn', activeTeam === 't2');

    const cssSide = activeTeam === 't1' ? 'p1' : 'p2';
    this.turnPill.classList.remove('p1', 'p2');
    this.turnPill.classList.add(cssSide);

    const powerSuffix = armedPowerId ? ` · ${POWERS[armedPowerId].name.toUpperCase()} ARMED!` : '';
    const teamColorLabel = activeTeam === 't1' ? 'BLUE' : 'RED';
    const unitTag = uiMeta?.teamSize > 1 && uiMeta?.activeBadge ? ` (${uiMeta.activeBadge})` : '';

    if (uiMeta?.isOnline) {
      const label = uiMeta.activePenName || teamColorLabel;
      const isMyShot = uiMeta.localTeamId === activeTeam && !isCpu;
      this.turnPill.textContent = isMyShot
        ? `YOUR TURN · DRAG ${teamColorLabel}${unitTag} PEN TO FLICK${powerSuffix}`
        : `${label.toUpperCase()} TURN · WAITING...${powerSuffix}`;
      return;
    }

    if (activeTeam === 't1') {
      const prefix = uiMeta?.teamSize > 1 ? `BLUE TEAM${unitTag}` : 'PLAYER 1';
      this.turnPill.textContent = `${prefix} TURN · DRAG BLUE PEN TO FLICK${powerSuffix}`;
    } else if (isCpu) {
      const prefix = uiMeta?.teamSize > 1 ? `AI RED${unitTag}` : 'SMART AI';
      this.turnPill.textContent = `${prefix} TURN · CALCULATING SHOT...${powerSuffix}`;
    } else {
      const prefix = uiMeta?.teamSize > 1 ? `RED TEAM${unitTag}` : 'PLAYER 2';
      this.turnPill.textContent = `${prefix} TURN · DRAG RED PEN TO FLICK${powerSuffix}`;
    }
  },

  setSimulatingStatus(shooterTeam, activePowerId = null, uiMeta = null) {
    const cssSide = shooterTeam === 't1' ? 'p1' : 'p2';
    this.turnPill.classList.remove('p1', 'p2');
    this.turnPill.classList.add(cssSide);
    if (activePowerId && POWERS[activePowerId]) {
      this.turnPill.textContent = `${POWERS[activePowerId].name.toUpperCase()} ACTIVE!`;
    } else if (uiMeta?.isOnline && shooterTeam !== uiMeta.localTeamId) {
      this.turnPill.textContent = 'RIVAL SHOT IN PLAY...';
    } else {
      this.turnPill.textContent = 'IN PLAY...';
    }
  },

  updateAimReadout({ isAiming, powerRatio, spinHint, armedPowerId }) {
    this.powerDock.classList.toggle('aiming-dim', Boolean(isAiming));
    if (!isAiming) {
      this.aimMeter.classList.add('hidden');
      return;
    }
    this.aimMeter.classList.remove('hidden');
    if (powerRatio <= 0.01) {
      this.aimBarFill.style.width = '0%';
      this.aimReadoutText.textContent = 'PULL BACK TO AIM · RELEASE NEAR CENTER TO CANCEL';
      return;
    }

    const pct = Math.round(powerRatio * 100);
    this.aimBarFill.style.width = `${pct}%`;

    let spinLabel = 'CENTER DRIVE';
    if (spinHint > 0.2) spinLabel = 'COUNTER-CLOCKWISE SPIN';
    else if (spinHint < -0.2) spinLabel = 'CLOCKWISE SPIN';

    const tagMap = {
      lightning: ' · LIGHTNING',
      strength: ' · SUPER STRENGTH',
      shockwave: ' · SHOCKWAVE PULSE',
      shield: ' · ANCHOR SHIELD',
      clone: ' · TELEPORT CLONES',
    };
    const boostTag = tagMap[armedPowerId] ?? '';

    this.aimReadoutText.textContent = `POWER ${pct}% · ${spinLabel}${boostTag}`;
  },

  syncSettingsUI(settings) {
    this.btnCamToggle.textContent = settings.cameraMode === 'top' ? 'Top View [C]' : '3D View [C]';
    this.btnMute.textContent = settings.muted ? 'Muted [M]' : 'Sound [M]';
    this.pauseCamSelect.value = settings.cameraMode;
    this.pauseVolume.value = String(Math.round(settings.volume * 100));
    this.pauseVolumeVal.textContent = `${Math.round(settings.volume * 100)}%`;
  },
};

const game = new PenFightGame(ui);

ui.powerButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.togglePowerSelection(btn.dataset.power);
  });
});

const HOTKEY_TO_POWER = {
  q: 'lightning',
  1: 'lightning',
  e: 'strength',
  2: 'strength',
  r: 'clone',
  5: 'clone',
  f: 'shield',
  4: 'shield',
  ' ': 'shockwave',
  spacebar: 'shockwave',
  3: 'shockwave',
};

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
    return;
  }
  const key = e.key === ' ' || e.code === 'Space' ? ' ' : e.key.toLowerCase();
  const mappedPower = HOTKEY_TO_POWER[key];
  if (mappedPower && game.state === 'AIMING') {
    if (key === ' ') {
      e.preventDefault();
    }
    game.togglePowerSelection(mappedPower);
  }
});

let selectedMode = '2p';
let selectedAiDifficulty = 'normal';
let selectedTeamSize = 1;
let selectedTarget = 3;
let onlineCreateTeamSize = 1;
let onlineTarget = 3;

const modeButtons = document.querySelectorAll('[data-mode]');
modeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.unlock();
    game.sound.playUiClick();
    selectedMode = btn.dataset.mode;
    modeButtons.forEach((b) => b.classList.toggle('selected', b === btn));
    ui.titleAiDiffGroup.classList.toggle('hidden', selectedMode !== 'cpu');
    ui.titleTargetGroup.classList.toggle('hidden', selectedMode === 'online');
    ui.btnStartMatch.textContent =
      selectedMode === 'online' ? 'Open Online Lobby' : 'Start Match';
  });
});

const aiDiffButtons = document.querySelectorAll('[data-ai-diff]');
aiDiffButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.unlock();
    game.sound.playUiClick();
    selectedAiDifficulty = btn.dataset.aiDiff;
    aiDiffButtons.forEach((b) => b.classList.toggle('selected', b === btn));
  });
});

const teamSizeButtons = document.querySelectorAll('[data-team-size]');
teamSizeButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.unlock();
    game.sound.playUiClick();
    selectedTeamSize = Number(btn.dataset.teamSize);
    onlineCreateTeamSize = selectedTeamSize;
    teamSizeButtons.forEach((b) => b.classList.toggle('selected', b === btn));
    document.querySelectorAll('[data-online-teamsize]').forEach((b) => {
      b.classList.toggle('selected', Number(b.dataset.onlineTeamsize) === onlineCreateTeamSize);
    });
  });
});

const targetButtons = document.querySelectorAll('[data-target]');
targetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.unlock();
    game.sound.playUiClick();
    selectedTarget = Number(btn.dataset.target);
    targetButtons.forEach((b) => b.classList.toggle('selected', b === btn));
  });
});

ui.btnStartMatch.addEventListener('click', () => {
  game.sound.unlock();
  if (selectedMode === 'online') {
    game.sound.playUiClick();
    ui.titleModal.classList.add('hidden');
    ui.syncOnlineUI(game.roomCtrl.getSummary());
    ui.showOnlineModal();
    return;
  }
  game.startNewMatch({
    mode: selectedMode,
    teamSize: selectedTeamSize,
    targetScore: selectedTarget,
    aiDifficulty: selectedAiDifficulty,
  });
});

// Pen Upgrades & Level modal handlers
let returnToModalAfterUpgrades = 'title';

function openUpgradesFrom(origin) {
  returnToModalAfterUpgrades = origin;
  game.sound.unlock();
  game.sound.playUiClick();
  ui.titleModal.classList.add('hidden');
  ui.victoryModal.classList.add('hidden');
  ui.onlineModal.classList.add('hidden');
  ui.syncProgressionUI(game.progression.getState());
  ui.showUpgradesModal();
}

document.getElementById('btn-open-upgrades').addEventListener('click', () => openUpgradesFrom('title'));
document.getElementById('btn-victory-upgrades').addEventListener('click', () => openUpgradesFrom('victory'));
document.getElementById('btn-online-edit-pen').addEventListener('click', () => openUpgradesFrom('online'));

document.getElementById('btn-close-upgrades').addEventListener('click', () => {
  game.sound.playUiClick();
  ui.hideUpgradesModal();
  if (returnToModalAfterUpgrades === 'victory') ui.victoryModal.classList.remove('hidden');
  else if (returnToModalAfterUpgrades === 'online') ui.onlineModal.classList.remove('hidden');
  else ui.showTitleScreen();
});

ui.upgPlayerName.addEventListener('input', (e) => {
  game.progression.setPlayerName(e.target.value);
  ui.syncProgressionUI(game.progression.getState());
  void game.roomCtrl.updateMyProfile(game.progression.getOnlineProfile());
});

ui.upgButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.playUiClick();
    if (game.progression.upgradeStat(btn.dataset.upgrade)) {
      ui.syncProgressionUI(game.progression.getState());
      void game.roomCtrl.updateMyProfile(game.progression.getOnlineProfile());
    }
  });
});

document.getElementById('btn-reset-upgrades').addEventListener('click', () => {
  game.sound.playUiClick();
  game.progression.resetUpgrades();
  ui.syncProgressionUI(game.progression.getState());
  void game.roomCtrl.updateMyProfile(game.progression.getOnlineProfile());
});

ui.sigButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.playPowerArm(btn.dataset.sigPower);
    game.progression.setSignaturePower(btn.dataset.sigPower);
    ui.syncProgressionUI(game.progression.getState());
    void game.roomCtrl.updateMyProfile(game.progression.getOnlineProfile());
  });
});

// Online Lobby handlers
const onlineConnectTeamButtons = document.querySelectorAll('[data-online-teamsize]');
onlineConnectTeamButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.playUiClick();
    onlineCreateTeamSize = Number(btn.dataset.onlineTeamsize);
    onlineConnectTeamButtons.forEach((b) => b.classList.toggle('selected', b === btn));
  });
});

document.querySelectorAll('[data-host-teamsize]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    game.sound.playUiClick();
    await game.roomCtrl.setRoomTeamSize(Number(btn.dataset.hostTeamsize));
  });
});

const onlineTargetButtons = document.querySelectorAll('[data-online-target]');
onlineTargetButtons.forEach((btn) => {
  btn.addEventListener('click', () => {
    game.sound.playUiClick();
    onlineTarget = Number(btn.dataset.onlineTarget);
    onlineTargetButtons.forEach((b) => b.classList.toggle('selected', b === btn));
  });
});

ui.btnOnlineCreate.addEventListener('click', async () => {
  game.sound.playUiClick();
  ui.onlineStatusMsg.textContent = 'Creating room...';
  try {
    await game.roomCtrl.createRoom(game.progression.getOnlineProfile(), onlineCreateTeamSize);
  } catch (err) {
    ui.onlineStatusMsg.textContent = err?.message || 'Could not create room.';
  }
});

ui.btnOnlineQuick.addEventListener('click', async () => {
  game.sound.playUiClick();
  ui.onlineStatusMsg.textContent = 'Finding match...';
  try {
    await game.roomCtrl.quickMatch(game.progression.getOnlineProfile(), onlineCreateTeamSize);
  } catch (err) {
    ui.onlineStatusMsg.textContent = err?.message || 'Could not join quick match.';
  }
});

ui.btnOnlineJoin.addEventListener('click', async () => {
  game.sound.playUiClick();
  const code = ui.onlineCodeInput.value.trim().toUpperCase();
  if (!code) {
    ui.onlineStatusMsg.textContent = 'Enter a room code first.';
    return;
  }
  ui.onlineStatusMsg.textContent = `Joining ${code}...`;
  try {
    await game.roomCtrl.joinRoom(code, game.progression.getOnlineProfile());
  } catch (err) {
    ui.onlineStatusMsg.textContent = err?.message || 'Failed to join room.';
  }
});

ui.btnOnlineSwitchTeam.addEventListener('click', async () => {
  game.sound.playUiClick();
  await game.roomCtrl.switchMyTeam();
});

ui.btnOnlineInvite.addEventListener('click', async () => {
  game.sound.playUiClick();
  try {
    const res = await game.roomCtrl.copyInviteLink();
    if (res?.copied) {
      ui.onlineStatusMsg.textContent = `Invite link copied! Share code ${game.roomCtrl.getCode()}`;
    } else if (res?.link) {
      ui.onlineStatusMsg.textContent = `Invite link: ${res.link}`;
    }
  } catch (err) {
    ui.onlineStatusMsg.textContent = err?.message || 'Unable to generate invite link.';
  }
});

document.getElementById('btn-online-leave').addEventListener('click', async () => {
  game.sound.playUiClick();
  await game.roomCtrl.leaveRoom();
  ui.onlineStatusMsg.textContent = 'Left room.';
});

ui.btnOnlineStart.addEventListener('click', () => {
  game.startOnlineMatchAsHost(onlineTarget);
});

document.getElementById('btn-close-online').addEventListener('click', async () => {
  game.sound.playUiClick();
  await game.roomCtrl.leaveRoom();
  ui.hideOnlineModal();
  ui.showTitleScreen();
});

document.getElementById('btn-open-credits').addEventListener('click', () => {
  game.sound.unlock();
  game.sound.playUiClick();
  ui.creditsModal.classList.remove('hidden');
});

document.getElementById('btn-pause-credits').addEventListener('click', () => {
  game.sound.playUiClick();
  ui.creditsModal.classList.remove('hidden');
});

document.getElementById('btn-close-credits').addEventListener('click', () => {
  game.sound.playUiClick();
  ui.creditsModal.classList.add('hidden');
});

ui.btnCamToggle.addEventListener('click', () => game.toggleCameraMode());
ui.btnMute.addEventListener('click', () => game.toggleMute());
ui.btnPause.addEventListener('click', () => game.pauseGame());

ui.btnResume.addEventListener('click', () => game.resumeGame());
ui.btnRestartMatch.addEventListener('click', () => game.restartMatch());
document.getElementById('btn-quit-title').addEventListener('click', () => game.returnToTitle());

ui.pauseCamSelect.addEventListener('change', (e) => {
  game.setCameraMode(e.target.value);
});

ui.pauseVolume.addEventListener('input', (e) => {
  game.setVolume(Number(e.target.value) / 100);
});

ui.btnPlayAgain.addEventListener('click', () => game.restartMatch());
document.getElementById('btn-victory-menu').addEventListener('click', () => game.returnToTitle());

void game.start();
