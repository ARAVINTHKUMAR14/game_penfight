import * as THREE from 'three';

/**
 * 3-Phase ("windup" -> "active" -> "impact") timing (>= 1.5s total animation per special)
 * & 50%-scale combat tuning for all 5 Small Magic special moves. Zero hit-stop pauses.
 */
export const SPECIAL_PHASE_SPECS = {
  lightning: {
    id: 'lightning',
    windupDur: 1.05,
    activeDur: 0.35,
    impactDur: 0.45,
    forceMult: 1.32, // 50% scaled boost over base shot
    massMult: 1.0,
    maxShake: 0.08, // <= 10% camera shake
  },
  strength: {
    id: 'strength',
    windupDur: 1.15,
    activeDur: 0.35,
    impactDur: 0.5,
    forceMult: 1.12,
    massMult: 2.1, // 50% scaled mass boost
    maxShake: 0.12, // <= 15% camera shake
  },
  clone: {
    id: 'clone',
    windupDur: 1.05,
    activeDur: 0.5,
    impactDur: 0.45,
    forceMult: 1.1,
    massMult: 1.0,
    maxShake: 0.07,
  },
  shield: {
    id: 'shield',
    windupDur: 1.1,
    activeDur: 0.4,
    impactDur: 0.45,
    forceMult: 0.85,
    massMult: 1.0,
    maxShake: 0.05,
  },
  shockwave: {
    id: 'shockwave',
    windupDur: 1.15,
    activeDur: 0.35,
    impactDur: 0.55,
    forceMult: 1.02,
    massMult: 1.0,
    maxShake: 0.11, // <= 15% camera shake
  },
};

/**
 * Modular orchestrator driving 1.5s-1.8s 3-phase special timelines (Wind-Up -> Active -> Impact),
 * pre-attack anime BGM music cues, pen animation poses, and 50%-scale pooled VFX.
 */
export class SmallMagicController {
  constructor(particles, sound, callbacks = {}) {
    this.particles = particles;
    this.sound = sound;
    this.callbacks = callbacks;
    this.sequence = null;
    this.tmpPos = new THREE.Vector3();
    this.tmpNibPos = new THREE.Vector3();
    this.tmpVisualPos = new THREE.Vector3();
    this.tmpVisualQuat = new THREE.Quaternion();
  }

  isRunningWindup() {
    return Boolean(this.sequence && this.sequence.phase === 'windup');
  }

  isBusy() {
    return Boolean(this.sequence);
  }

  cancel() {
    this.sound?.stopAttackMusic?.();
    this.particles?.hideHeroProps?.();
    if (this.sequence?.pen) {
      this.sequence.pen.setSpecialPose?.(0, 0, 0, 0);
    }
    this.callbacks.onCinematicEnd?.();
    this.sequence = null;
  }

  startSequence({
    powerId,
    pen,
    dir,
    powerRatio,
    strikeWorld,
    bonuses,
    forceMultiplier,
    spinMultiplier,
  }) {
    const spec = SPECIAL_PHASE_SPECS[powerId];
    if (!spec) return false;

    this.cancel();
    this.sequence = {
      powerId,
      spec,
      pen,
      dir: dir.clone().normalize(),
      powerRatio,
      strikeWorld: strikeWorld.clone(),
      bonuses,
      forceMultiplier,
      spinMultiplier,
      phase: 'windup',
      elapsed: 0,
      fxTimer: 0,
      impactTriggered: false,
      impulseLaunched: false,
    };

    // Start pre-attack anime charge background music + hero camera cinematic cut-in!
    this.sound?.playPreAttackMusic?.(powerId, spec.windupDur);
    this.callbacks.onCinematicStart?.(this.sequence);
    this._emitPhaseStartFx('windup', this.sequence);
    return true;
  }

  notifyContact(pen, contactPos) {
    if (!this.sequence || this.sequence.pen !== pen) return;
    if (this.sequence.phase === 'active' && !this.sequence.impactTriggered) {
      this._enterImpactPhase(contactPos);
    }
  }

  _emitPhaseStartFx(phase, seq) {
    const pos = seq.pen.body.position;
    this.tmpPos.set(pos.x, pos.y, pos.z);
    this.tmpNibPos.set(0, 0, 2.35).applyQuaternion(seq.pen.root.quaternion).add(this.tmpPos);

    if (phase === 'windup') {
      if (seq.powerId === 'lightning') {
        this.particles.emitLightningWindupSparks(this.tmpNibPos);
      } else if (seq.powerId === 'strength') {
        this.particles.emitStrengthWindupAura(this.tmpPos);
      } else if (seq.powerId === 'clone') {
        this.particles.emitCloneWindupTrail(this.tmpPos);
      } else if (seq.powerId === 'shield') {
        this.particles.emitShieldWindupSwirl(this.tmpPos);
      } else if (seq.powerId === 'shockwave') {
        this.particles.emitShockwaveWindupInk(this.tmpPos);
      }
      return;
    }

    if (phase === 'impact') {
      if (seq.powerId === 'lightning') {
        this.particles.emitLightningImpact(this.tmpPos);
      } else if (seq.powerId === 'strength') {
        this.particles.emitStrengthImpact(this.tmpPos);
      } else if (seq.powerId === 'clone') {
        this.particles.emitCloneInkSplatter(this.tmpPos);
      } else if (seq.powerId === 'shield') {
        this.particles.emitShieldDeflect(this.tmpPos);
      }
      this.callbacks.onImpactShake?.(seq.spec.maxShake);
    }
  }

  _enterImpactPhase(posOverride = null) {
    const seq = this.sequence;
    if (!seq || seq.impactTriggered) return;
    seq.impactTriggered = true;
    seq.phase = 'impact';
    seq.elapsed = 0;
    seq.pen.setSpecialPose?.(0, 0, 0, 0);

    const pos = posOverride ?? seq.pen.body.position;
    this.tmpPos.set(pos.x, pos.y, pos.z);
    if (seq.powerId === 'shockwave') {
      this.callbacks.onShockwaveStrikeImpact?.(seq.pen, this.tmpPos);
    } else {
      this._emitPhaseStartFx('impact', seq);
    }
  }

  update(dt) {
    const seq = this.sequence;
    if (!seq) return;
    if (seq.pen.eliminated) {
      this.cancel();
      return;
    }

    seq.elapsed += dt;
    seq.fxTimer += dt;

    if (seq.phase === 'windup') {
      const p = Math.min(1, seq.elapsed / seq.spec.windupDur);
      const easeOut = 1 - Math.pow(1 - p, 2);
      const timeSec = performance.now() * 0.001;

      if (seq.powerId === 'lightning') {
        const vib = Math.sin(p * 42) * 0.04;
        seq.pen.setSpecialPose?.(0.42 * easeOut + vib, -0.75 * easeOut, 0, 0.08 * easeOut);
        if (seq.fxTimer >= 0.11) {
          seq.fxTimer = 0;
          this.tmpNibPos
            .set(0, 0, 2.35)
            .applyQuaternion(seq.pen.root.quaternion)
            .add(seq.pen.body.position);
          this.particles.emitLightningWindupSparks(this.tmpNibPos);
        }
      } else if (seq.powerId === 'strength') {
        // Lift high & pitch nib down (+X rotation tilts +Z nib downward for smash slam)
        seq.pen.setSpecialPose?.(1.85 * Math.sin(p * Math.PI * 0.5), 0, 0, 0.56 * easeOut);
        if (seq.fxTimer >= 0.12) {
          seq.fxTimer = 0;
          this.particles.emitStrengthWindupAura(seq.pen.body.position);
        }
      } else if (seq.powerId === 'clone') {
        const shimmer = Math.sin(p * 36) * 0.08;
        seq.pen.setSpecialPose?.(0.45 * Math.sin(p * Math.PI), -0.35 * easeOut + shimmer, 0, 0.14 * easeOut);
        if (seq.fxTimer >= 0.11) {
          seq.fxTimer = 0;
          this.particles.emitCloneWindupTrail(seq.pen.body.position);
        }
      } else if (seq.powerId === 'shield') {
        // Plant pen vertically nib-first into wood desk (+PI/2) quickly while summoning 3D Anchor & Chains
        const plantPhase = Math.min(1, p * 3.0);
        const plantEase = 1 - Math.pow(1 - plantPhase, 2);
        seq.pen.setSpecialPose?.(
          1.35 * plantEase,
          0,
          p * Math.PI * 2.5,
          Math.PI * 0.48 * plantEase,
        );
        if (seq.fxTimer >= 0.14) {
          seq.fxTimer = 0;
          this.particles.emitShieldWindupSwirl(seq.pen.body.position);
        }
      } else if (seq.powerId === 'shockwave') {
        // Levitate inside swirling dark ink tornado nib pointed downward
        seq.pen.setSpecialPose?.(1.45 * Math.sin(p * Math.PI * 0.5), 0, p * Math.PI * 2, 0.42 * easeOut);
        if (seq.fxTimer >= 0.11) {
          seq.fxTimer = 0;
          this.particles.emitShockwaveWindupInk(seq.pen.body.position);
        }
      }

      if (seq.pen.getVisualPose) {
        seq.pen.getVisualPose(this.tmpVisualPos, this.tmpVisualQuat);
      } else {
        this.tmpVisualPos.copy(seq.pen.body.position);
        this.tmpVisualQuat.copy(seq.pen.root.quaternion);
      }
      this.particles.updateHeroProp?.(
        seq.powerId,
        seq.pen.body.position,
        this.tmpVisualPos,
        this.tmpVisualQuat,
        seq.dir,
        p,
        timeSec,
      );

      if (seq.elapsed >= seq.spec.windupDur) {
        seq.phase = 'active';
        seq.elapsed = 0;
        seq.fxTimer = 0;
        this.particles.hideHeroProps?.();
        this.callbacks.onCinematicEnd?.();
        if (!seq.impulseLaunched) {
          seq.impulseLaunched = true;
          this.callbacks.onExecuteActivePhase?.(seq);
        }
      }
      return;
    }

    if (seq.phase === 'active') {
      const p = Math.min(1, seq.elapsed / seq.spec.activeDur);
      if (seq.powerId === 'lightning') {
        seq.pen.setSpecialPose?.(0.42 * (1 - p), 0, 0, 0.08 * (1 - p));
      } else if (seq.powerId === 'strength') {
        seq.pen.setSpecialPose?.(1.85 * (1 - p), 0, 0, 0.56 * (1 - p));
      } else if (seq.powerId === 'shield') {
        seq.pen.setSpecialPose?.(1.25 * (1 - p), 0, Math.PI * 2.5, 1.35 * (1 - p));
      } else if (seq.powerId === 'shockwave') {
        seq.pen.setSpecialPose?.(1.45 * (1 - p), 0, Math.PI * 2, 0.42 * (1 - p));
      } else {
        seq.pen.setSpecialPose?.(0, 0, 0, 0);
      }

      if (seq.elapsed >= seq.spec.activeDur) {
        if (seq.powerId !== 'shockwave') {
          this._enterImpactPhase();
        } else {
          seq.phase = 'impact';
          seq.elapsed = 0;
          seq.pen.setSpecialPose?.(0, 0, 0, 0);
          this.callbacks.onShockwaveStrikeImpact?.(seq.pen, seq.pen.body.position);
        }
      }
      return;
    }

    if (seq.phase === 'impact') {
      seq.pen.setSpecialPose?.(0, 0, 0, 0);
      if (seq.elapsed >= seq.spec.impactDur) {
        this.sequence = null;
      }
    }
  }
}
